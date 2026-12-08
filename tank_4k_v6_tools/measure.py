import cv2, numpy as np
SRC='tank_4k_v5_frames_orig'
R=60  # search radius
regions={'hillR':(2950,150,3750,600),'hillL':(150,420,1150,820),'sun':(820,40,1220,420),'bar':(40,1960,1500,2140),'ground':(100,1050,900,1500)}
f0=cv2.imread(f'{SRC}/000.png')
def chan(im):  # max channel keeps contrast under the red tint
    return im.max(axis=2)
t0=chan(f0)
for i in range(60):
    f=chan(cv2.imread(f'{SRC}/{i:03d}.png'))
    out=[]
    for n,(x0,y0,x1,y1) in regions.items():
        tpl=t0[y0:y1,x0:x1]
        sx0,sy0=max(0,x0-R),max(0,y0-R)
        win=f[sy0:min(2160,y1+R),sx0:min(3840,x1+R)]
        r=cv2.matchTemplate(win,tpl,cv2.TM_CCOEFF_NORMED)
        _,mx,_,loc=cv2.minMaxLoc(r)
        out.append(f'{n}=({loc[0]+sx0-x0:+d},{loc[1]+sy0-y0:+d}|{mx:.2f})')
    print(i,' '.join(out))
