// Estimates how far a small greyscale picture has moved between video frames.
// Offsets are in pixels: positive x means the scene moved right, y down.
export class ShiftTracker{
  constructor(width,height){
    this.width=width;this.height=height;this.key=this.previous=null;
    this.offset=[0,0];this.velocity=[0,0];
    this.integral=new Float64Array((width+1)*(height+1));
  }
  // Subtract the local average, so exposure and lighting changes cancel out.
  detail(grey){
    const {width:w,height:h,integral:s}=this,out=new Float32Array(w*h),radius=5;let energy=0;
    for(let y=0;y<h;y++){let row=0;for(let x=0;x<w;x++){row+=grey[y*w+x];s[(y+1)*(w+1)+x+1]=s[y*(w+1)+x+1]+row;}}
    for(let y=0;y<h;y++){
      const top=Math.max(0,y-radius)*(w+1),bottom=Math.min(h,y+radius+1)*(w+1),rows=(bottom-top)/(w+1);
      for(let x=0;x<w;x++){
        const left=Math.max(0,x-radius),right=Math.min(w,x+radius+1);
        const value=grey[y*w+x]-(s[bottom+right]-s[top+right]-s[bottom+left]+s[top+left])/(rows*(right-left));
        out[y*w+x]=value;energy+=Math.abs(value);
      }
    }
    this.energy=energy/(w*h);return out;
  }
  // Half-size copy for the wide search; also suppresses sensor noise.
  halve(full){
    const w=this.width,hw=w>>1,hh=this.height>>1,out=new Float32Array(hw*hh);
    for(let y=0;y<hh;y++)for(let x=0;x<hw;x++){const i=y*2*w+x*2;out[y*hw+x]=(full[i]+full[i+1]+full[i+w]+full[i+w+1])/4;}
    return out;
  }
  difference(from,to,w,h,ox,oy,step){
    let sum=0,count=0;
    for(let y=Math.max(0,-oy);y<Math.min(h,h-oy);y+=step)
      for(let x=Math.max(0,-ox),end=Math.min(w,w-ox);x<end;x+=step){sum+=Math.abs(to[(y+oy)*w+x+ox]-from[y*w+x]);count++;}
    return count?sum/count:Infinity;
  }
  match(from,to,expected){
    const {width:w,height:h}=this,hw=w>>1,hh=h>>1,limitX=Math.floor(hw*.55),limitY=Math.floor(hh*.55);
    const clamp=(value,limit)=>Math.max(-limit,Math.min(limit,value));
    const cx=clamp(Math.round(expected[0]/2),limitX),cy=clamp(Math.round(expected[1]/2),limitY);
    let best=Infinity,bx=0,by=0,total=0,count=0;
    for(let oy=Math.max(-limitY,cy-4);oy<=Math.min(limitY,cy+4);oy++)
      for(let ox=Math.max(-limitX,cx-7);ox<=Math.min(limitX,cx+7);ox++){
        const value=this.difference(from.half,to.half,hw,hh,ox,oy,1);total+=value;count++;
        if(value<best){best=value;bx=ox;by=oy;}
      }
    const quality=total?1-best/(total/count):0;
    const at=(x,y,step=1)=>this.difference(from.full,to.full,w,h,x,y,step);
    const sx=bx*2,sy=by*2;best=Infinity;
    for(let oy=sy-1;oy<=sy+1;oy++)for(let ox=sx-1;ox<=sx+1;ox++){const value=at(ox,oy,2);if(value<best){best=value;bx=ox;by=oy;}}
    // The minimum of |difference| is V-shaped, not a parabola.
    const centre=at(bx,by);
    const refine=(low,high)=>{const slope=Math.max(low,high)-centre;return slope>0?Math.max(-.5,Math.min(.5,(low-high)/(2*slope))):0;};
    return {offset:[bx+refine(at(bx-1,by),at(bx+1,by)),by+refine(at(bx,by-1),at(bx,by+1))],quality};
  }
  push(grey){
    const full=this.detail(grey),current={full,half:this.halve(full)};let result={dx:0,dy:0,quality:0,lost:false};
    if(!this.key){this.key=this.previous=current;return result;}
    const good=match=>match.quality>=.3&&this.energy>=1;
    // Compare with a kept picture rather than the last one: errors then add up
    // only when that picture is replaced, and a still phone does not drift.
    let match=this.match(this.key,current,[this.offset[0]+this.velocity[0],this.offset[1]+this.velocity[1]]);
    let move=[match.offset[0]-this.offset[0],match.offset[1]-this.offset[1]],replace=false;
    if(!good(match)){replace=true;match=this.match(this.previous,current,this.velocity);move=match.offset;}
    result.quality=match.quality;
    if(good(match)){[result.dx,result.dy]=move;this.velocity=move;this.offset=[this.offset[0]+move[0],this.offset[1]+move[1]];}
    else{result.lost=true;this.velocity=[0,0];replace=true;}
    if(replace||Math.abs(this.offset[0])>this.width*.25||Math.abs(this.offset[1])>this.height*.25){this.key=current;this.offset=[0,0];}
    this.previous=current;return result;
  }
}
