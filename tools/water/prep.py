import json,numpy as np,glob,struct
from PIL import Image
from scipy.spatial import cKDTree
A='assets/geo/'   # 在專案根目錄執行
H=np.zeros((5400,10800),'f4');Cv=np.zeros((5400,10800),'f4')
for i in range(12):
  for j in range(6):
    try:a=np.asarray(Image.open(f'{A}g{i}_{j}.png'))
    except FileNotFoundError: continue
    H[j*900:j*900+900,i*900:i*900+900]=8900*(a[1800:2700,:900]/255.)**2
    c=a[:1800].astype('f4');Cv[j*900:j*900+900,i*900:i*900+900]=(c[::2,::2]+c[1::2,::2]+c[::2,1::2]+c[1::2,1::2])/1020
def samp(R,lo,la):
    u=(lo+180)*30-.5;v=(90-la)*30-.5;i=np.floor(u).astype(int);j=np.clip(np.floor(v).astype(int),0,5398);fu=u-i;fv=v-j;a=lambda y,x:R[y,x%10800]
    return (a(j,i)*(1-fu)+a(j,i+1)*fu)*(1-fv)+(a(j+1,i)*(1-fu)+a(j+1,i+1)*fu)*fv
def parts(g):
    if not g: return []
    c=g['coordinates'];t=g['type']
    return {'LineString':[c],'MultiLineString':c,'Polygon':c[:1],'MultiPolygon':[p[0] for p in c]}[t] if c else []
def dp(P,tol):
    k=np.cos(np.radians(P[:,1].mean()));Q=P*[k,1];keep=np.zeros(len(P),bool);keep[[0,-1]]=1;st=[(0,len(P)-1)]
    while st:
        a,b=st.pop()
        if b-a<2: continue
        d=Q[b]-Q[a];L=np.hypot(*d);R=Q[a+1:b]-Q[a]
        e=np.abs(d[0]*R[:,1]-d[1]*R[:,0])/L if L>1e-9 else np.hypot(R[:,0],R[:,1])
        m=e.argmax()
        if e[m]>tol: m+=a+1;keep[m]=1;st+=[(a,m),(m,b)]
    return P[keep]
def dense(P,s):
    out=[P[:1]]
    for a,b in zip(P,P[1:]):
        n=max(1,int(np.ceil(np.hypot((b[0]-a[0])*np.cos(np.radians(a[1])),b[1]-a[1])/s)));t=np.arange(1,n+1)[:,None]/n;out.append(a+(b-a)*t)
    return np.concatenate(out)
rv=[]
for f in ('ne_10m_rivers_lake_centerlines','ne_10m_rivers_europe','ne_10m_rivers_north_america'):
    for q in json.load(open(f+'.json'))['features']:
        p=q['properties'];r=p.get('scalerank');r=6 if r is None else r
        for c in parts(q['geometry']):
            P=np.array([x[:2] for x in c],'f8')
            if len(P)>1: rv.append([int(r),P,'Inter' in (p.get('featurecla') or '')])
def pav(y,w):   # 由源頭到河口不遞增
    b=[]
    for v,k in zip(y,w):
        b.append([v,k,1])
        while len(b)>1 and b[-2][0]<b[-1][0]: v2,k2,n2=b.pop();v1,k1,n1=b.pop();b.append([(v1*k1+v2*k2)/(k1+k2),k1+k2,n1+n2])
    return np.concatenate([[v]*n for v,_,n in b])
# 同一幹流常被切成多段：先接起來再定方向與水位
from collections import defaultdict
key=lambda p:(round(p[0],3),round(p[1],3))
def join(L):
    ends=defaultdict(list)
    for i,(r,P,_) in enumerate(L): ends[key(P[0])].append(i);ends[key(P[-1])].append(i)
    used=set();out=[]
    for i in range(len(L)):
        if i in used: continue
        used.add(i);r,P,m=L[i]
        for side in (0,1):
            while True:
                e=P[-1] if side else P[0];c=[k for k in ends[key(e)] if k not in used and L[k][0]==r]
                if len(ends[key(e)])!=2 or not c: break
                k=c[0];used.add(k);Q=L[k][1]
                if side: P=np.concatenate([P,(Q if key(Q[0])==key(e) else Q[::-1])[1:]])
                else: P=np.concatenate([(Q if key(Q[-1])==key(e) else Q[::-1])[:-1],P])
        out.append([r,P,m])
    return out
rv=join(rv);print('rivers',len(rv))
out=[];done_pts=[];done_lv=[];tree=None
rv.sort(key=lambda x:(x[0],-len(x[1])))
res=[]
for n,(r,P,_) in enumerate(rv):
    P=dense(dp(P,.006),.05);h=samp(H,P[:,0],P[:,1]);c=samp(Cv,P[:,0],P[:,1]);h=np.where(c<.5,0,h)
    if len(P)>3 and h[:max(2,len(h)//5)].mean()<h[-max(2,len(h)//5):].mean(): P=P[::-1];h=h[::-1];c=c[::-1]
    res.append([r,P,pav(np.maximum(h-np.minimum(h*.1,8),0),np.ones(len(h))),c])
# 支流匯入：末端水位等於幹流水位（由大到小處理）
grid=defaultdict(list)
for r,P,L,c in res:
    e=P[-1];g=(int(e[0]//.2),int(e[1]//.2));best=None
    for a in(-1,0,1):
        for b in(-1,0,1):
            for X,Y,Z in grid.get((g[0]+a,g[1]+b),()):
                d=np.hypot(X-e[0],Y-e[1])
                if d<.06 and(best is None or d<best[0]): best=(d,Z)
    if best and c[-1]>.5:
        s=np.arange(len(L))[::-1]*5.5;off=best[1]-L[-1]                   # 80 km 內漸變到幹流水位
        L=L+off*np.clip(1-s/80,0,1);L=np.minimum.accumulate(np.maximum(L,best[1]))
    elif c[-1]<=.6: L=np.where(c<.5,0,L);s=np.arange(len(L))[::-1]*5.5;L=np.minimum(L,np.minimum.accumulate(L)) 
    res_i=np.maximum(L,0)
    for q,l in zip(P,res_i): grid[(int(q[0]//.2),int(q[1]//.2))].append((q[0],q[1],l))
    out.append((r,P,res_i,c[-1]<=.6))
# 輸出：河川 [階級, 是否入海, 點數] + 點(經度、緯度 0.001°、水位 0.1 m)；湖泊相同，水位單一
lk=[]
for f in ('ne_10m_lakes','ne_10m_lakes_europe','ne_10m_lakes_north_america'):
    for q in json.load(open(f+'.json'))['features']:
        for c in parts(q['geometry']):
            P=np.array([x[:2] for x in c],'f8');k=np.cos(np.radians(P[:,1].mean()));ar=abs(np.dot(P[:-1,0],P[1:,1])-np.dot(P[1:,0],P[:-1,1]))/2*k*12321
            if ar<4: continue
            P=dp(P[:len(P)//2+1],.004).tolist()[:-1]+dp(P[len(P)//2:],.004).tolist();P=np.array(P)
            if len(P)<4: continue
            c=samp(Cv,P[:,0],P[:,1])
            if (c<.6).mean()>.5: continue
            lk.append((P,max(0.,float(np.percentile(samp(H,P[:,0],P[:,1]),25)))))
# 重新精簡河川點（位置與水位一起）
hdr=[];lon=[];lat=[];lev=[]
def put(r,sea,P,L):
    hdr.extend([r,int(sea),len(P)]);lon.extend(np.round(P[:,0]*1000).astype(int));lat.extend(np.round(P[:,1]*1000).astype(int));lev.extend(np.round(np.clip(L*8,0,65535)).astype(int))
for r,P,L,s in out:
    put(r,s,P,L)
nr=len(out)
for P,l in lk: put(0,0,P,np.full(len(P),l))
lon=np.array(lon);lat=np.array(lat);lev=np.array(lev);n=np.array(hdr).reshape(-1,3);st=np.concatenate([[0],np.cumsum(n[:,2])[:-1]])
first=np.stack([lon[st],lat[st]],1).astype('<i4')
def delta(a): d=np.diff(a,prepend=0);d[st]=0;return d.astype('<i2')
dl=np.diff(lev,prepend=0);dl[st]=lev[st];pl=lambda a:np.frombuffer(a.tobytes(),'u1').reshape(-1,2).T.tobytes()
b=struct.pack('<4sIII',b'RIV1',nr,len(lk),len(lon))+n.astype('<u2').tobytes()+first.tobytes()+pl(delta(lon))+pl(delta(lat))+pl(dl.astype('<u2'))
w=1024;h=-(-len(b)//w);im=np.zeros(w*h,'u1');im[:len(b)]=np.frombuffer(b,'u1');Image.fromarray(im.reshape(h,w)).save(A+'rivers.png',compress_level=9)
import os;print(nr,len(lk),len(lon),len(b),os.path.getsize(A+'rivers.png'),np.abs(delta(lon)).max(),np.abs(delta(lat)).max())
