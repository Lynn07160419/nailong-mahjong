import {parentPort} from 'node:worker_threads';
import {chooseBotAction} from './bots.mjs';
parentPort.on('message',({id,view,seat,level})=>{
  try{parentPort.postMessage({id,action:chooseBotAction(view,seat,level)});}
  catch(error){parentPort.postMessage({id,error:{name:error.name,message:error.message}});}
});
