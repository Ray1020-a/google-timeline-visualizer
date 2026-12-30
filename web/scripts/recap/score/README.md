# 回顧影片配樂

做法依照 [YC815/real-sample-score](https://github.com/YC815/real-sample-score)：只用真實錄音取樣，先定情緒曲線再寫音符，不用合成器，也不用預告片式的 riser。

每首有 30、45、60、75、90 秒五個版本，都對齊影片的三個時間點：2.5 秒標題換成統計畫面、結束前 7 秒鏡頭拉遠、結束前 5.4 秒地點清單出現（音樂在這附近到最高點）。

曲子以 30 秒版寫成。較長的版本會回到中段，每次換一件樂器演奏旋律，音量逐步往上，最後接到同一個結尾。速度和原版相差 5% 以內。

| 版本 | 小節 | 速度 | LUFS | True peak (dB) | 最響 (秒) |
| --- | --- | --- | --- | --- | --- |
| arcade-30 | 11 | 1.0 | -14.0 | -2.14 | 24.5 |
| arcade-45 | 18 | 1.026 | -14.0 | -2.02 | 39.5 |
| arcade-60 | 25 | 1.037 | -14.0 | -2.14 | 55.0 |
| arcade-75 | 34 | 0.982 | -14.0 | -2.14 | 69.5 |
| arcade-90 | 41 | 0.997 | -14.0 | -2.14 | 85.0 |
| horizon-30 | 8 | 1.0 | -14.0 | -2.17 | 26.0 |
| horizon-45 | 13 | 1.033 | -14.0 | -2.18 | 42.0 |
| horizon-60 | 19 | 0.993 | -14.0 | -2.18 | 56.5 |
| horizon-75 | 24 | 1.012 | -14.0 | -2.16 | 71.0 |
| horizon-90 | 30 | 0.991 | -14.0 | -2.17 | 84.5 |
| morning-30 | 10 | 1.0 | -14.0 | -2.16 | 24.5 |
| morning-45 | 16 | 1.049 | -14.0 | -1.98 | 39.5 |
| morning-60 | 24 | 0.982 | -14.0 | -2.1 | 54.5 |
| morning-75 | 30 | 1.012 | -14.0 | -1.97 | 69.5 |
| morning-90 | 37 | 1.004 | -14.0 | -1.85 | 84.5 |
| nightdrive-30 | 9 | 1.0 | -14.0 | -2.12 | 24.5 |
| nightdrive-45 | 15 | 1.007 | -14.0 | -2.17 | 39.5 |
| nightdrive-60 | 21 | 1.01 | -14.0 | -2.16 | 54.5 |
| nightdrive-75 | 27 | 1.012 | -14.0 | -2.12 | 69.5 |
| nightdrive-90 | 33 | 1.013 | -14.0 | -2.05 | 84.5 |
| postcard-30 | 12 | 1.0 | -14.0 | -2.18 | 24.5 |
| postcard-45 | 20 | 1.007 | -14.0 | -2.16 | 39.5 |
| postcard-60 | 28 | 1.01 | -14.0 | -2.14 | 54.5 |
| postcard-75 | 36 | 1.012 | -14.0 | -2.17 | 69.5 |
| postcard-90 | 44 | 1.013 | -14.0 | -2.15 | 84.5 |

30 秒版的情緒曲線（每 2 秒的音量，dB）：

| 曲目 | 0 → 30 秒 |
| --- | --- |
| arcade | -19 -22 -18 -18 -18 -16 -16 -17 -16 -17 -16 -16 -15 -17 -31 |
| horizon | -27 -22 -21 -20 -18 -18 -17 -16 -17 -16 -15 -15 -14 -13 -29 |
| morning | -24 -20 -21 -17 -17 -16 -18 -15 -15 -15 -17 -16 -14 -17 -31 |
| nightdrive | -18 -19 -17 -17 -17 -16 -16 -16 -16 -16 -17 -16 -14 -17 -31 |
| postcard | -23 -23 -18 -18 -19 -18 -18 -17 -16 -15 -16 -16 -13 -15 -29 |

以上是程式量出來的數字，還沒有人耳試聽驗收。

## 取樣來源

樂器與殘響來自 macOS 上 GarageBand／Logic 的音色庫與 Apple Impulse Responses。成品可以放進自己的影片，但不能把取樣單獨抽出來散布，也不能重新包成取樣包或罐頭音樂販售。

打擊與環境聲來自 Freesound，全部是 CC0：

| ID | 檔名與作者 |
| --- | --- |
| [642476](https://freesound.org/s/642476/) | Cajon Bass Druim  02.wav by MirandaViscous |
| [345636](https://freesound.org/s/345636/) | Frame drum_oneshot_RAW_13.wav by cabled_mess |
| [486140](https://freesound.org/s/486140/) | taiko.wav by Anuj_Shrestha1 |
| [486141](https://freesound.org/s/486141/) | taiko2.wav by Anuj_Shrestha1 |
| [125022](https://freesound.org/s/125022/) | Snare Normal Hit Brushes.wav by captain k man |
| [85699](https://freesound.org/s/85699/) | Old_Suitcase_Latch_lock.aif by tmkappelt |
| [85700](https://freesound.org/s/85700/) | Old_Suitcase_Latch_open.aif by tmkappelt |
| [734471](https://freesound.org/s/734471/) | Percussion, Improv Shaker, Hit 10 by quatricise |
| [698136](https://freesound.org/s/698136/) | Metal click by alexdarek |
| [160678](https://freesound.org/s/160678/) | typewriter.wav by BMacZero |
| [448474](https://freesound.org/s/448474/) | es-stamp.wav by eddies2000 |
| [381854](https://freesound.org/s/381854/) | suitcase_click_open_sqeeeek.wav by sqeeeek |
| [652624](https://freesound.org/s/652624/) | Vinyl Crackle.mp3 by crunchymaniac |
| [177851](https://freesound.org/s/177851/) | Box Latch.wav by Motion_S |
| [817158](https://freesound.org/s/817158/) | Rail Clicks by craigsmith |

## 重新產生

需要裝有 GarageBand 音色庫的 Mac、Python（numpy、scipy、soundfile、pyloudnorm）和 ffmpeg，並先自行下載上表的 Freesound 檔案。

```bash
python scan.py map.json
python compose.py map.json <freesound-mp3-dir> <out-dir> [曲名 或 曲名-秒數]
```
