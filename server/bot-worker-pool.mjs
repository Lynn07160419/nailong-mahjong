import {Worker} from 'node:worker_threads';
export class BotWorkerPool{
  constructor(){this.queue=[];this.next=0;this.worker=null;this.active=null;this.closed=false;}
  start(){
    if(this.worker||this.closed)return;
    const worker=new Worker(new URL('./bot-worker.mjs',import.meta.url),{resourceLimits:{maxOldGenerationSizeMb:128}});this.worker=worker;worker.unref();
    worker.on('message',message=>{if(this.worker!==worker||message.id!==this.active?.id)return;clearTimeout(this.timer);const job=this.active;this.active=null;message.error?job.reject(Object.assign(new Error(message.error.message),{name:message.error.name})):job.resolve(message.action);this.drain();});
    worker.on('error',error=>{if(this.worker===worker)this.fail(error);});
    worker.on('exit',code=>{if(this.worker===worker)this.fail(new Error('机器人进程已退出 '+code));});
  }
  request(view,seat,level='high'){if(this.closed)return Promise.reject(new Error('服务器关闭'));return new Promise((resolve,reject)=>{this.queue.push({id:++this.next,view,seat,level,resolve,reject});this.start();this.drain();});}
  drain(){
    if(this.closed||this.active||!this.queue.length)return;
    this.active=this.queue.shift();this.worker.postMessage({id:this.active.id,view:this.active.view,seat:this.active.seat,level:this.active.level});
    this.timer=setTimeout(()=>this.fail(new Error('机器人计算超时')),1500);this.timer.unref();
  }
  fail(error){
    clearTimeout(this.timer);this.worker?.terminate();this.worker=null;
    const jobs=[...(this.active?[this.active]:[]),...this.queue];this.active=null;this.queue=[];for(const job of jobs)job.reject(error);
  }
  close(){this.closed=true;this.fail(new Error('服务器关闭'));}
}
