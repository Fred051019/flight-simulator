import json,numpy as np,sys,os
import onnxruntime as rt
from kokoro_onnx import Kokoro
from voices import *
o=rt.SessionOptions();o.intra_op_num_threads=1
k=Kokoro.from_session(rt.InferenceSession('m/kokoro-v1.0.onnx',o,providers=['CPUExecutionProvider']),'m/voices-v1.0.bin')
S=json.load(open('script.json'));os.makedirs('c',exist_ok=True)
i,n=int(sys.argv[1]),int(sys.argv[2])
J=[(ap,x) for ap in S for x in S[ap]]
for ap,x in J[i::n]:
    f=f"c/{ap}.{x['key']}.npy"
    if os.path.exists(f): continue
    v=CAST[ap][x['role']=='radar']
    a,_=k.create(x['say'],voice=v,speed=1.0 if x['key'].endswith('.contact') else speed(v),lang=lang(v));np.save(f,a.astype('f4'))
