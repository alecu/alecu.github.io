// Firefox's Error.stack starts with a frame, without Error.message. Preserve
// both explicitly when crossing worker boundaries; PythonError.message holds
// the useful Python exception and traceback.
export function describeError(error,stage='') {
  const message=typeof error==='string'?error:String(error?.message||error||'Unknown error');
  const type=typeof error?.type==='string'?error.type:typeof error?.name==='string'?error.name:'';
  const stack=typeof error?.stack==='string'?error.stack:'';
  const lines=message.trim().split(/\r?\n/).map(line=>line.trim()).filter(Boolean);
  const exception=[...lines].reverse().find(line=>/^(?:[\w.]*Error|[\w.]*Exception|SystemExit|KeyboardInterrupt)(?::|$)/.test(line));
  const truncatedPython=/^(?:PythonError:\s*)?Traceback \(most recent call last\):?$/.test(exception||lines[0]||'');
  const reason=truncatedPython&&type?type:exception||lines[0]||type||'Unknown error';
  const summary=stage?`${stage}: ${reason}`:reason;
  const details=[stage&&`Stage: ${stage}`,type&&`Exception type: ${type}`,message,stack&&stack!==message?stack:''].filter(Boolean).join('\n\n');
  return {summary,stage,type,message,stack,details};
}
export function workerError(data){
  const info=data.errorInfo||describeError(data.error||'An emulator worker failed.');
  const error=new Error(info?.summary||data.error||'An emulator worker failed.');
  error.details=info?.details||data.error;
  return error;
}
export function stageError(error,stage){
  if(error?.details)return error;
  return workerError({errorInfo:describeError(error,stage)});
}
