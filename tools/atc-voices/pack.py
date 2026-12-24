# 把片段接成每座機場一個 MP3 與 index.json
import json,numpy as np,subprocess,os
S=json.load(open('script.json'));O='../../assets/atc/';os.makedirs(O,exist_ok=True);R=24000;ix={}
for ap in S:
    out=[np.zeros(int(.3*R),'f4')];t=.3;m={}
    for x in S[ap]:
        a=np.load(f"c/{ap}.{x['key']}.npy");e=np.abs(a);th=.012*e.max();w=np.where(e>th)[0]
        a=a[max(0,w[0]-int(.025*R)):w[-1]+int(.06*R)].copy();n=int(.008*R);a[:n]*=np.linspace(0,1,n);a[-n:]*=np.linspace(1,0,n)
        a*=.12/np.sqrt(np.mean(a[np.abs(a)>.02*np.abs(a).max()]**2));a=np.clip(a,-.98,.98)
        m[x['key']]=[round(t,3),round(len(a)/R,3)];g=np.zeros(int(.16*R),'f4');out+=[a,g];t+=(len(a)+len(g))/R
    p=np.concatenate(out).astype('f4').tobytes()
    subprocess.run(['ffmpeg','-v','error','-y','-f','f32le','-ar',str(R),'-ac','1','-i','-','-ar','16000','-b:a','32k','-map_metadata','-1',O+ap+'.mp3'],input=p,check=True)
    ix[ap]=m;print(ap,round(t),os.path.getsize(O+ap+'.mp3'))
json.dump(ix,open(O+'index.json','w'),separators=(',',':'))
