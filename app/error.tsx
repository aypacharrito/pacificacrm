"use client";
import {ScreenProblem} from "./components/Screen";
/** Anything a single screen could not contain still ends in a page with a way out, never an empty one. */
export default function PageError({error,reset}:{error:Error;reset:()=>void}){
  return <main className="screen-problem-page"><ScreenProblem error={error} onRetry={reset}/></main>;
}
