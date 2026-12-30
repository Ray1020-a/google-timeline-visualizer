# Builds the measured file -> pitch map for the chosen instruments (names are not trusted).
import glob, json, os, sys
import numpy as np, soundfile as sf
from concurrent.futures import ProcessPoolExecutor
GB="/Library/Application Support/GarageBand/Instrument Library/Sampler/Sampler Files/"; LG="/Library/Application Support/Logic/"
def pitch(x,sr,lo,hi):
    x=x.astype(np.float64); pk=int(np.argmax(np.abs(x[:int(sr*.6)]))); vals=[]
    n=16384 if lo<70 else 8192
    for k in range(5):
        a=pk+int(.06*sr)+k*int(.06*sr); s=x[a:a+n]
        if len(s)<n: break
        s=(s-s.mean())*np.hanning(n); f=np.fft.rfft(s,2*n); r=np.fft.irfft(np.abs(f)**2)[:n]; w=np.fft.irfft(np.abs(np.fft.rfft(np.hanning(n),2*n))**2)[:n]; r=r/np.maximum(w,w[0]*1e-3); r/=r[0]+1e-20
        a0,b0=int(sr/hi),min(int(sr/lo),int(n*.7)); seg=r[a0:b0]; m=seg.max()
        c=[i for i in range(a0+1,b0-1) if r[i]>r[i-1] and r[i]>=r[i+1] and r[i]>.9*m]
        if not c: continue
        i=c[0]; d=(r[i-1]-r[i+1])/(2*(r[i-1]-2*r[i]+r[i+1])); vals.append(sr/(i+d))
    if len(vals)<3: return None
    m=69+12*np.log2(np.array(vals)/440); 
    return float(np.median(m)),float(np.ptp(m)*100)
def one(a):
    inst,f,s,e,lo,hi=a
    x,sr=sf.read(f,start=s,stop=e,always_2d=True,dtype='float32'); x=x.mean(1); p=pitch(x,sr,lo,hi)
    return (inst,dict(file=f,start=s,end=e if e else -1,midi=p[0],spread=p[1],dur=len(x)/sr,peak=float(np.abs(x).max()))) if p else None
def slices(f):
    info=sf.info(f); sr=info.samplerate; x,_=sf.read(f,always_2d=True,dtype='float32'); x=np.abs(x).max(1); h=441; e=np.maximum.reduceat(x,np.arange(0,len(x),h)); out=[];last=-999
    for k in range(3,len(e)-60):
        prev=e[max(0,k-12):k].max() 
        if e[k]>.012 and e[k]>6*prev+.002 and k-last>40: out.append(k*h-60); last=k
    return [(max(0,a),min(b,a+sr*7)) for a,b in zip(out,out[1:]+[len(x)]) if b-a>sr*.6]
if __name__=="__main__":
    J=[]
    for inst,pat,lo,hi in [("strings",GB+"String Ensemble/*",38,1500),("horn",GB+"Horn Solo/*sus_mf/*.wav",60,1000),("flute",GB+"Flute Solo/*sus_mf/*.wav",200,2400),("flutest",GB+"Flute Solo/Flute_stac_mp1/*.wav",200,2400),("clar",GB+"Clarinet Solo/Clarinet_stac_mp1/*.wav",120,2000),("ebass",GB+"Fingerstyle Electric Bass/*.aif",35,400),("ubass",GB+"Upright Jazz Bass/*",35,400),("epiano",LG+"Alchemy Samples/Keys/Electric Pianos/EPiano Mrk II/*.wav",28,1200)]:
        for f in sorted(glob.glob(pat)):
            # One string file rings an octave above its label and slightly sharp.
            if os.path.isfile(f) and not f.endswith('09m9bG#1 M.wav'): J.append((inst,f,0,None,lo,hi))
    for inst,f,lo,hi in [("piano",LG+"EXS Factory Samples/01 Acoustic Pianos/Steinway Piano_consolidated.caf",28,2100),("guitar",LG+"EXS Factory Samples/07 Guitars/02 Acoustic Guitars/Acoustic Guitar_consolidated.caf",70,1200)]:
        for a,b in slices(f): J.append((inst,f,a,b,lo,hi))
    M={}
    with ProcessPoolExecutor(6) as p:
        for r in p.map(one,J,chunksize=8):
            if r and r[1]['spread']<35: M.setdefault(r[0],[]).append(r[1])
    for k,v in M.items():
        n=sorted(set(round(e['midi']) for e in v)); print(k,len(v),n[0],n[-1],'median dur %.1f'%np.median([e['dur'] for e in v]))
    json.dump(M,open(sys.argv[1],'w'))
