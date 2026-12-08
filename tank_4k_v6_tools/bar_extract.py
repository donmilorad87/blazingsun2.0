"""Recover the static bar overlay (icons + text) as RGBA by matting it against two differently tinted frames."""
import cv2, numpy as np, sys
SRC='tank_4k_v5_frames_orig'
BAR_Y0=1930
CLEAN_X=(1230,1300)   # columns with bare bar background

def bar_bg(frame):
    """Per-row background colour of the bar (it is uniform along x)."""
    return np.median(frame[BAR_Y0:,CLEAN_X[0]:CLEAN_X[1]].astype(np.float32),axis=1)[:,None,:]

def extract():
    c0=cv2.imread(f'{SRC}/000.png'); c1=cv2.imread(f'{SRC}/015.png')
    b0,b1=bar_bg(c0),bar_bg(c1)
    p0=c0[BAR_Y0:].astype(np.float32); p1=c1[BAR_Y0:].astype(np.float32)
    db=b0-b1
    alpha=1-((p0-p1)*db).sum(axis=2)/(db*db).sum(axis=2)
    alpha=np.clip(alpha,0,1); alpha[alpha<0.04]=0
    fg=np.clip((p0-(1-alpha[...,None])*b0)/np.maximum(alpha[...,None],1e-3),0,255)
    return fg,alpha

def groups(alpha,gap=40):
    cols=np.nonzero(alpha.max(axis=0)>0.1)[0]
    cuts=np.nonzero(np.diff(cols)>gap)[0]
    starts=np.r_[cols[0],cols[cuts+1]]; ends=np.r_[cols[cuts],cols[-1]]
    out=[]
    for s,e in zip(starts,ends):
        rows=np.nonzero(alpha[:,s:e+1].max(axis=1)>0.1)[0]
        out.append((int(s),int(e)+1,int(rows[0]),int(rows[-1])+1))
    return out

if __name__=='__main__':
    fg,a=extract()
    for g in groups(a): print('group x',g[0],g[1],'w',g[1]-g[0],'y',g[2]+BAR_Y0,g[3]+BAR_Y0,'h',g[3]-g[2])
    chk=np.full(fg.shape,(255,0,255),np.float32)
    cv2.imwrite(sys.argv[1],cv2.resize((fg*a[...,None]+chk*(1-a[...,None])).astype(np.uint8),None,fx=0.5,fy=0.5))
    x0,x1,y0,y1=groups(a)[2]
    print('text outline colour',fg[(y0+y1)//2,x0+3],'alpha there',a[(y0+y1)//2,x0+3])
