import { ALL_FORMATS, BufferSource, CanvasSource, EncodedAudioPacketSource, EncodedPacketSink, Input, Mp4OutputFormat, Output, Quality, StreamTarget } from 'mediabunny';
import { createMp4OutputSink, MemoryMp4Sink } from '../mp4-sink';
import type { Mp4ExportResult } from '../mp4-sink';
import { buildVideoFormat, estimatedOutputBytes, fitFormatToOutputLimit, MAX_OPFS_OUTPUT_BYTES, MAX_OUTPUT_BYTES, probeVideoFormat } from '../video-format';
import type { VideoAspectRatio } from '../video-format';
import { Basemap } from './basemap';
import { buildCamera } from './journey';
import type { Journey } from './journey';
import { renderFrame } from './render';
import type { Texts } from './stage';
import type { Theme } from './themes';

export class UnsupportedVideoError extends Error {}

export interface RecapExport {
  journey: Journey;
  theme: Theme;
  texts: Texts;
  aspect: VideoAspectRatio;
  shortEdge: number;
  frameRate: number;
  /** AAC in an MP4 container. Its packets are copied as they are, so no browser audio encoder is needed. */
  soundtrack: ArrayBuffer | null;
  /** Keeps the file in memory, for browsers whose private storage fails. */
  inMemory?: boolean;
  onProgress: (fraction: number) => void;
  signal: AbortSignal;
}

export async function exportRecap(options: RecapExport): Promise<Mp4ExportResult> {
  const { journey, theme, texts, signal } = options;
  let format = fitFormatToOutputLimit(buildVideoFormat(options.aspect, options.shortEdge, options.frameRate), journey.seconds, MAX_OPFS_OUTPUT_BYTES);
  let codec = await probeVideoFormat(format);
  if (!codec) throw new UnsupportedVideoError();
  const sink = await createMp4OutputSink({
    maxBytes: MAX_OPFS_OUTPUT_BYTES, estimatedBytes: estimatedOutputBytes(format, journey.seconds), signal,
    ...(options.inMemory ? { sinkFactory: () => new MemoryMp4Sink() } : {}),
  });
  if (sink.kind === 'memory') {
    // No private storage, as in Safari's private windows. Memory holds far less, so the picture is compressed to fit.
    format = fitFormatToOutputLimit(format, journey.seconds, MAX_OUTPUT_BYTES);
    codec = await probeVideoFormat(format);
    if (!codec) { await sink.abort(); throw new UnsupportedVideoError(); }
  }
  const canvas = document.createElement('canvas');
  canvas.width = format.width;
  canvas.height = format.height;
  const camera = buildCamera(journey, format.width / format.height);
  let map: Basemap | null = null;
  let output: Output | null = null;
  try {
    map = new Basemap(theme.map, format.width, format.height, camera(0), true);
    const frames = journey.seconds * format.frameRate;
    output = new Output({
      format: new Mp4OutputFormat({ fastStart: 'reserve' }),
      target: new StreamTarget(new WritableStream({ write: ({ data, position }) => sink.write(data, position, signal) }), { chunked: true, chunkSize: 2 * 1024 * 1024 }),
    });
    const video = new CanvasSource(canvas, { codec: 'avc', fullCodecString: codec, quality: new Quality({ bitrate: format.bitrate }), keyFrameInterval: 2 });
    output.addVideoTrack(video, { frameRate: format.frameRate, maximumPacketCount: frames });

    let music: { source: EncodedAudioPacketSource; packets: Awaited<ReturnType<EncodedPacketSink['getFirstPacket']>>[]; config: AudioDecoderConfig } | null = null;
    if (options.soundtrack) {
      const input = new Input({ source: new BufferSource(options.soundtrack), formats: ALL_FORMATS });
      const track = await input.getPrimaryAudioTrack();
      const config = await track?.getDecoderConfig();
      if (track && config) {
        const packets = [];
        for await (const packet of new EncodedPacketSink(track).packets()) {
          // The first AAC packet is encoder padding that sits before zero.
          if (packet.timestamp >= 0 && packet.timestamp < journey.seconds) packets.push(packet);
        }
        music = { source: new EncodedAudioPacketSource('aac'), packets, config };
        output.addAudioTrack(music.source, { maximumPacketCount: packets.length });
      }
    }
    output.setMetadataTags({ title: texts.title });
    await output.start();

    let nextPacket = 0;
    for (let frame = 0; frame < frames; frame += 1) {
      signal.throwIfAborted();
      const time = frame / format.frameRate;
      const pose = camera(time);
      renderFrame(canvas, await map.paintComplete(pose, signal), theme, journey, pose, time, texts);
      await video.add(time, 1 / format.frameRate);
      // Keep the two tracks interleaved so players can start before the file has fully loaded.
      while (music && nextPacket < music.packets.length && music.packets[nextPacket]!.timestamp <= time + 0.5) {
        await music.source.add(music.packets[nextPacket]!, nextPacket === 0 ? { decoderConfig: music.config } : undefined);
        nextPacket += 1;
      }
      options.onProgress((frame + 1) / frames);
    }
    await output.finalize();
    return await sink.finalize(signal);
  } catch (error) {
    await output?.cancel().catch(() => undefined);
    await sink.abort().catch(() => undefined);
    throw error;
  } finally {
    map?.dispose();
  }
}
