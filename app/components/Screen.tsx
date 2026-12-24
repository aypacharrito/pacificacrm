"use client";
import {Component,lazy,Suspense,useState,type ComponentType,type ReactNode} from "react";
import {rememberScreen} from "../lib/reopen-screen";

/** The browser's wording when a file it asks for is gone, usually because a newer release replaced it. */
const missing=(error:unknown)=>/dynamically imported module|importing a module script|unable to preload css|failed to load module|chunk/i.test(String((error as Error)?.message??error));

export function ScreenProblem({error,onRetry}:{error:unknown;onRetry:()=>void}){
  const outdated=missing(error);
  return <div className="screen-problem" role="alert">
    <img src="/pacifica-mark.png" width={44} height={44} alt=""/>
    <h2>{outdated?"This screen needs a quick reload":"This screen ran into a problem"}</h2>
    <p>{outdated?"Pacifica was probably updated while it was open. If you’re on a call, finish it first.":"The rest of Pacifica is still working."}</p>
    <div>
      {!outdated&&<button type="button" onClick={onRetry}>Try again</button>}
      <button type="button" className={outdated?undefined:"is-quiet"} onClick={()=>{rememberScreen();window.location.reload()}}>Reload Pacifica</button>
    </div>
  </div>;
}

/** Keeps one broken screen from taking the whole workspace, and any call in progress, down with it. */
class ScreenGuard extends Component<{children:ReactNode;onRetry:()=>void;onFail:()=>void},{error:unknown;failed:boolean}>{
  state={error:null as unknown,failed:false};
  static getDerivedStateFromError(error:unknown){return {error,failed:true}}
  componentDidCatch(){this.props.onFail()}
  render(){
    if(!this.state.failed)return this.props.children;
    return <ScreenProblem error={this.state.error} onRetry={()=>{this.props.onRetry();this.setState({error:null,failed:false})}}/>;
  }
}

/** A screen whose code downloads when it is first needed. It shows `pending` meanwhile and always ends in the screen or a way out. */
export function screen<P extends object>(load:()=>Promise<{default:ComponentType<P>}>,pending:ReactNode){
  // One more try covers a dropped connection.
  const fetchScreen=()=>load().catch(()=>new Promise(done=>setTimeout(done,400)).then(load));
  let current=lazy(fetchScreen);
  return function Screen(props:P){
    const [Panel,setPanel]=useState(()=>current);
    // A failed download is remembered by React, so the next attempt needs a fresh one.
    return <ScreenGuard onFail={()=>{current=lazy(fetchScreen)}} onRetry={()=>setPanel(()=>current)}>
      <Suspense fallback={pending}><Panel {...props}/></Suspense>
    </ScreenGuard>;
  };
}
