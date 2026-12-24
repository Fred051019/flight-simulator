import numpy as np,sys,os
from PIL import Image
from scipy import ndimage as N
Image.MAX_IMAGE_PIXELS=None
A='assets/geo/'   # 在專案根目錄執行
for id in sys.argv[1:]:
  for k,km,n,u in (('n',49,1024,4.),('f',260,2048,12.)):
    w=np.asarray(Image.open(f'{A}{id}_{k}_w.png').convert('L'))>0;px=km*1000/w.shape[0]
    h0=(np.asarray(Image.open(f'{A}{id}_{k}_h.png')).astype('f4')-100)*(.5 if k=='n' else 1);gy,gx=np.gradient(h0,km*1000/h0.shape[0]);sl=np.asarray(Image.fromarray(np.hypot(gx,gy)).resize(w.shape,Image.BILINEAR))
    lb,c=N.label(w);I=np.arange(1,c+1);bad=(N.median(sl,lb,I)>(.09 if k=='n' else .12))&(N.median(np.asarray(Image.fromarray(h0).resize(w.shape,Image.BILINEAR)),lb,I)>70)          # 山影被誤判成水面：整塊剔除
    drop=np.concatenate([[False],bad])[lb]
    if drop.any(): w=w&~drop;Image.fromarray(w).save(f'{A}{id}_{k}_w.png',optimize=True)
    d=(N.distance_transform_edt(~w)-N.distance_transform_edt(w))*px;d-=np.sign(d)*px/2
    if w.shape[0]!=n: # 保留細河：取水側較強者
        q=w.shape[0]//n;b=d.reshape(n,q,n,q);m=b.mean((1,3));d=np.where(b.min((1,3))<0,np.minimum(m,b.min((1,3))*.6),m)
    s=np.clip(np.round(128+d/u),0,255).astype('u1');Image.fromarray(s).save(f'{A}{id}_{k}_s.png',compress_level=9)
    h=(np.asarray(Image.open(f'{A}{id}_{k}_h.png')).astype('f4')-100)*(.5 if k=='n' else 1);m=h.shape[0]
    W=np.asarray(Image.fromarray((w*255).astype('u1')).resize((m,m),Image.BOX)).astype('f4')/255;W=W*(W>.35)
    z=np.maximum(h,0)*W;sg=(450 if k=='n' else 900)/(km*1000/m);a,c=N.gaussian_filter(z,sg),N.gaussian_filter(W,sg);ok=c>1e-3
    L=np.where(ok,a/np.maximum(c,1e-6),0);idx=N.distance_transform_edt(~ok,return_distances=False,return_indices=True) if ok.any() else None
    if idx is not None: L=L[tuple(idx)]
    L=np.asarray(Image.fromarray(L.astype('f4')).resize((512,512),Image.BILINEAR));Image.fromarray(np.round(L*8).astype('u2')).save(f'{A}{id}_{k}_l.png',compress_level=9)
    inland=w&(np.asarray(Image.fromarray(h).resize(w.shape,Image.BILINEAR))>1)
    print(id,k,'dropped',int(drop.sum()),w.shape,h.shape,'water',w.mean().round(3),'inland',inland.mean().round(4),'max lvl',L.max().round(),[os.path.getsize(f'{A}{id}_{k}_{q}.png')//1024 for q in 'sl'])
