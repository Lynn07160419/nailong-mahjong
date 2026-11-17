import {parentPort} from 'node:worker_threads';
import {chooseMcrAction} from './mcr-bot.mjs';
parentPort.on('message',({id,view,seat})=>{
  try{parentPort.postMessage({id,action:chooseMcrAction(view,seat)});}
  catch(error){parentPort.postMessage({id,error:{name:error.name,message:error.message}});}
});
