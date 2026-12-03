import React,{useState} from 'react';
import NoteReminders from '../../app/components/NoteReminders.tsx';

export default function ReminderInspector({leads}){
  const [selected,setSelected]=useState(null);
  const [host,setHost]=useState(null);
  return React.createElement(React.Fragment,null,
    React.createElement(NoteReminders,{leads,onOpen:setSelected,selectedLeadId:selected,inspectorHost:host}),
    selected!==null&&React.createElement('aside',{role:'dialog'},
      React.createElement('button',{onClick:()=>setSelected(null),'aria-label':'Close contact'},'Close'),
      React.createElement('div',{ref:setHost})));
}
