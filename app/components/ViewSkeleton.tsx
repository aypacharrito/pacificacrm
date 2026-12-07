// Placeholder shown while a tab's code or first data arrives: the shape of the page instead of "Loading…" text.
export default function ViewSkeleton({label="Loading",rows=6,variant="list"}:{label?:string;rows?:number;variant?:"list"|"grid"|"panel"}){
  return <div className={`view-skeleton view-skeleton-${variant}`} role="status" aria-label={label} aria-busy="true">
    <span className="view-skeleton-title" aria-hidden="true"/>
    <div className="view-skeleton-body" aria-hidden="true">{Array.from({length:variant==="grid"?35:rows},(_,index)=><i key={index}><b/><b/></i>)}</div>
  </div>;
}
