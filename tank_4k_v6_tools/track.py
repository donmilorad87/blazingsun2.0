"""Find the 3 front-barrel stars in every frame by template matching (G channel survives the red tint)."""
import cv2, numpy as np, json, sys
SRC='tank_4k_v5_frames_orig'
X0,Y0,X1,Y1=500,650,2500,1500
HALF=22
def find(i, tpl):
    g=cv2.imread(f'{SRC}/{i:03d}.png')[Y0:Y1,X0:X1,1]
    r=cv2.matchTemplate(g,tpl,cv2.TM_CCOEFF_NORMED)
    out=[]
    for _ in range(4):
        _,mx,_,loc=cv2.minMaxLoc(r)
        out.append((round(mx,2),loc[0]+X0+HALF,loc[1]+Y0+HALF))
        cv2.circle(r,loc,30,-1,-1)
    return out
if __name__=='__main__':
    f0=cv2.imread(f'{SRC}/000.png')
    tpl=f0[1123-HALF:1123+HALF,1730-HALF:1730+HALF,1].copy()
    res={}
    for i in range(60):
        res[i]=find(i,tpl); print(i,res[i])
    json.dump(res,open(sys.argv[1],'w'))
