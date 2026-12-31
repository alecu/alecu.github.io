// One outstanding board request. Pair adjacent completed draws by the
// acknowledgement actually accepted by the CPU worker. All timestamps
// use performance.timeOrigin + performance.now() in their own context.
const stages=['After draw to ack','Ack delivery to CPU','CPU ack to next job',
  'Copy board upload','CPU to page','Page to graphics','Graphics queue',
  'Graphics work','Graphics reply to page','Draw'];
const phases=['Upload and validation','Scene packet','Model registry','Palette','Scene assembly'];

export class GraphicsProfile {
  previous=null;
  rows=[];
  draw(trace,begin,decoded,end){
    const previous=this.previous;
    this.previous=trace?{id:trace.id,end}:null;
    if(!previous||!trace?.ack||trace.ack.id!==previous.id||trace.phases?.length!==phases.length)return;
    const {ack}=trace;
    const marks=[previous.end,ack.sent,ack.received,trace.ready,trace.sent,begin,
      trace.received,trace.start,trace.end,decoded,end];
    const calls=trace.frame-ack.frame;
    const core=trace.coreMs-ack.coreMs;
    if(!Number.isFinite(core)||core<0)return;
    if(!marks.every(Number.isFinite)||!Number.isInteger(calls)||calls<1||
       !trace.phases.every(ms=>Number.isFinite(ms)&&ms>=0))return;
    // Workers can independently round their clocks. Clamp small inversions
    // to the measured page interval, without inflating the sum of stages.
    const durations=[];
    let last=previous.end;
    for(const mark of marks.slice(1)){
      if(mark<last-2||mark>end+2)return;
      const next=Math.min(end,Math.max(mark,last));
      durations.push(next-last);
      last=next;
    }
    // The CPU takes acknowledgements between ticks. The core delta
    // therefore includes just the complete ticks leading up to this job.
    this.rows.push([end-previous.end,...durations,...trace.phases,core,calls]);
  }
  lines(gaps,format){
    const lines=['Graphics pipeline · '+this.rows.length+' of '+gaps+' frame gaps'];
    if(!this.rows.length)return lines;
    const column=i=>this.rows.map(row=>row.at(i));
    ['Draw to draw',...stages].forEach((label,i)=>lines.push(label+' '+format(column(i))));
    lines.push('Within graphics work · mean / p95 in ms');
    phases.forEach((label,i)=>lines.push(label+' '+format(column(1+stages.length+i))));
    lines.push('Core time within CPU ack to job · ms '+format(column(-2)));
    lines.push('CPU calls from ack to job · mean / p95 '+format(column(-1)));
    return lines;
  }
}
