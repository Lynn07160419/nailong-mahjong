// Downloaded voice clips are played at their original pitch and speed.
export const VOICE_FILES={chi:'chi',pong:'pong',kong:'kong',hu:'hu',zimo:'zimo'};

export class RecordedVoicePlayer{
  constructor({context,destination,enabled,onActive=()=>{},fetchAudio=(...args)=>fetch(...args),now=Date.now}){
    this.context=context;this.destination=destination;this.enabled=enabled;this.onActive=onActive;
    this.fetchAudio=fetchAudio;this.now=now;this.cache=new Map();this.queue=[];
    this.generation=0;this.running=null;this.current=null;
  }
  load(kind){
    if(!Object.hasOwn(VOICE_FILES,kind))return Promise.resolve(null);
    if(!this.cache.has(kind)){
      const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),5000);
      const url=new URL(`../assets/audio/voice-v1/${VOICE_FILES[kind]}.mp3`,import.meta.url);
      const promise=Promise.resolve().then(()=>this.fetchAudio(url,{signal:controller.signal}))
        .then(response=>{if(!response.ok)throw new Error('Voice clip unavailable');return response.arrayBuffer();})
        .then(data=>this.context.decodeAudioData(data))
        .catch(()=>{this.cache.delete(kind);return null;}).finally(()=>clearTimeout(timer));
      this.cache.set(kind,promise);
    }
    return this.cache.get(kind);
  }
  preload(){if(this.enabled())for(const kind of Object.keys(VOICE_FILES))void this.load(kind);}
  play(kind){
    if(!this.enabled()||!Object.hasOwn(VOICE_FILES,kind))return;
    // Keep simultaneous wins in order, without replaying a long backlog.
    if(this.queue.length>=4)this.queue.shift();
    this.queue.push({kind,at:this.now()});void this.drain(this.generation).catch(()=>{});
  }
  async drain(generation){
    if(this.running===generation)return;
    this.running=generation;
    try{
      while(generation===this.generation&&this.queue.length){
        const job=this.queue.shift(),buffer=await this.load(job.kind);
        if(generation!==this.generation)return;
        if(!buffer||!this.enabled()||this.now()-job.at>8000||this.context.state!=='running')continue;
        this.onActive(true);
        await new Promise(resolve=>{
          const source=this.context.createBufferSource();source.buffer=buffer;source.connect(this.destination);
          const finish=()=>{source.disconnect();if(this.current?.source===source)this.current=null;resolve();};
          this.current={source,finish};source.onended=finish;
          try{source.start();}catch{finish();}
        });
      }
    }finally{
      if(this.running===generation){this.running=null;this.onActive(false);}
    }
  }
  stop(){
    this.generation++;this.queue=[];this.running=null;
    const playing=this.current;this.current=null;
    if(playing){playing.source.onended=null;try{playing.source.stop();}catch{}playing.finish();}
    this.onActive(false);
  }
}
