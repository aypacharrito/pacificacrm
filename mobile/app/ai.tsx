import {ScaledText as Text} from "../src/components/Primitives";
import React,{useEffect,useRef,useState} from "react";
import { Image, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import {useAuth} from "@clerk/expo";
import {router,useLocalSearchParams} from "expo-router";
import * as ImagePicker from "expo-image-picker";
import {manipulateAsync,SaveFormat} from "expo-image-manipulator";
import {Screen} from "../src/components/Screen";
import {Avatar,Button,Card,FadeIn,Field,Glass,Icon,IconTile,ListRow,Muted,PressableScale,Segmented,usePalette} from "../src/components/Primitives";
import CoveMark from "../src/components/CoveMark";
import {tileColors} from "../src/lib/theme";
import {useWorkspace} from "../src/state/WorkspaceProvider";
import {scanContactDocument,askPacifica,getWorkspace,putWorkspace,type MobileAiResult} from "../src/lib/api";
import {documentContactFields,capturedContact,cleanContactDraft,matchingContact,type ContactDraft} from "../src/lib/contact-capture";

export default function AiScreen(){const {userId}=useAuth();return <AiWorkspace key={userId||"signed-out"}/>;}
function AiWorkspace(){
  const p=usePalette(),{getToken,userId}=useAuth(),{workspace,refresh}=useWorkspace();
  const [prompt,setPrompt]=useState(""),[photo,setPhoto]=useState<string>(),[result,setResult]=useState<MobileAiResult>();
  const [draft,setDraft]=useState<ContactDraft>(),[busy,setBusy]=useState(false),[error,setError]=useState(""),[saved,setSaved]=useState<number>(),[asked,setAsked]=useState("");
  const {start}=useLocalSearchParams<{start?:string}>();
  const scroller=useRef<ScrollView>(null);
  // "Photograph contact details" on the Cove bar opens straight into the camera.
  const started=useRef(false);
  useEffect(()=>{if(start==="camera"&&!started.current){started.current=true;void pick(true)}},[start]);
  const inFlight=useRef(false),saveId=useRef(0);
  const owner=useRef(userId);useEffect(()=>{owner.current=userId;return()=>{owner.current=undefined}},[userId]);
  async function pick(camera:boolean){
    if(inFlight.current)return;inFlight.current=true;setBusy(true);setError("");
    try{
      if(camera){const permission=await ImagePicker.requestCameraPermissionsAsync();if(!permission.granted)throw new Error("Allow camera access in phone settings, or choose a photo instead.");}
      const selected=camera?await ImagePicker.launchCameraAsync({mediaTypes:["images"],quality:1}):await ImagePicker.launchImageLibraryAsync({mediaTypes:["images"],quality:1,selectionLimit:1});
      if(selected.canceled)return;
      const asset=selected.assets[0];if(!asset)throw new Error("No photo selected.");const scale=Math.min(1,1800/Math.max(asset.width,asset.height));
      const image=await manipulateAsync(asset.uri,[{resize:{width:Math.max(1,Math.round(asset.width*scale)),height:Math.max(1,Math.round(asset.height*scale))}}],{compress:.75,format:SaveFormat.JPEG,base64:true});
      if(!image.base64||image.base64.length>2_500_000)throw new Error("Photo is too large. Crop closer to the contact details and try again.");
      setPhoto(`data:image/jpeg;base64,${image.base64}`);setDraft(undefined);setSaved(undefined);setResult(undefined);
      setPrompt("Create a contact draft from the visible name, phone number and other contact details. Leave anything unreadable blank.");
    }catch(reason){setError(reason instanceof Error?reason.message:"Could not open this photo.")}
    finally{inFlight.current=false;setBusy(false);}
  }
  async function analyze(override?:string){
    const question=(override??prompt).trim();
    if(inFlight.current||(!question&&!photo))return;
    setAsked(photo?"Read this photo":question);if(!photo)setPrompt("");
    const account=userId;inFlight.current=true;setBusy(true);setError("");setSaved(undefined);
    try{
      const token=await getToken();if(!token)throw new Error("Sign in to use Cove.");
      let answer:MobileAiResult;
      if(photo){const scan=await scanContactDocument(token,photo),e=scan.extraction;
        answer={summary:"Document details are ready to review.",notice:[scan.notice,scan.missingFields?.length?`Check missing or unreadable fields: ${scan.missingFields.join(", ")}`:""].filter(Boolean).join(" "),createLead:cleanContactDraft({...e,name:String(e.fullName||[e.firstName,e.middleName,e.lastName].filter(Boolean).join(" ")),vehicle:[e.vehicleYear,e.vehicleMake,e.vehicleModel].filter(Boolean).join(" "),line:"home-auto",notes:Array.isArray(e.otherFields)?e.otherFields.map((f:{label:string;value:string})=>`${f.label}: ${f.value}`).join("\n"):""})};
      }else answer=await askPacifica(token,question,undefined,workspace);
      if(owner.current!==account)return;
      setResult(answer);setDraft(answer.createLead?cleanContactDraft(answer.createLead):undefined);saveId.current=Date.now();
    }catch(reason){setError(reason instanceof Error?reason.message:"AI could not read this photo. Try again.");}
    finally{inFlight.current=false;setBusy(false);}
  }
  async function save(){
    if(!draft||inFlight.current||saved)return;
    const account=userId;inFlight.current=true;setBusy(true);setError("");
    try{
      const contact=capturedContact(draft,saveId.current),token=await getToken();if(!token)throw new Error("Sign in before saving.");
      const latest=await getWorkspace(token);if(owner.current!==account)return;
      const duplicate=matchingContact(latest.leads,draft);
      if(duplicate){setError(duplicate.deletedAt?"This contact already exists in deleted contacts. Restore it in Contacts instead of creating a duplicate.":"This number or email already belongs to a contact. Open the existing contact instead.");if(!duplicate.deletedAt)setSaved(duplicate.id);return;}
      if(latest.leads.length>=5000)throw new Error("Your workspace contact limit has been reached. Manage contacts before adding another.");
      await putWorkspace(token,{...latest,leads:[contact,...latest.leads]});
      if(owner.current!==account)return;
      setSaved(contact.id);setPhoto(undefined);await refresh();
    }catch(reason){setError(reason instanceof Error?reason.message:"Could not save. Your draft is still here; retry when online.");}
    finally{inFlight.current=false;setBusy(false);}
  }
  const empty=!asked&&!result&&!photo&&!draft&&!saved;
  return <Screen scroll={false}>
    <KeyboardAvoidingView style={{flex:1}} behavior={Platform.OS==="ios"?"padding":undefined}>
    <View style={styles.header}>
      <CoveMark size={32}/>
      <View style={{flex:1}}><Text style={[styles.headerTitle,{color:p.text}]}>Cove</Text><Muted style={{fontSize:13}}>{busy?"Thinking…":"Your workspace assistant"}</Muted></View>
      <Pressable accessibilityRole="button" accessibilityLabel="Close Cove" hitSlop={10} onPress={()=>router.back()} style={[styles.close,{backgroundColor:p.fill}]}><Icon ios="xmark" android="close" size={14} color={p.muted} weight="bold"/></Pressable>
    </View>
    <ScrollView ref={scroller} onContentSizeChange={()=>scroller.current?.scrollToEnd({animated:true})} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive" contentContainerStyle={styles.thread}>
    {empty?<FadeIn style={{gap:16}}>
      <Text style={[styles.hello,{color:p.text}]}>How can I help?</Text>
      <View style={styles.tiles}>
        {suggestions.map((item,index)=><FadeIn key={item.title} index={index} style={styles.tileCell}>
          <PressableScale accessibilityRole="button" disabled={busy} onPress={()=>item.camera?void pick(true):void analyze(item.prompt)} style={[styles.tile,{backgroundColor:p.card}]}>
            <IconTile ios={item.ios as never} android={item.android} color={item.color} size={30}/>
            <View><Text style={{color:p.text,fontSize:16,fontWeight:"600",letterSpacing:-.3}}>{item.title}</Text><Muted style={{fontSize:13,lineHeight:17}}>{item.detail}</Muted></View>
          </PressableScale>
        </FadeIn>)}
      </View>
    </FadeIn>:null}
    {asked?<FadeIn style={[styles.you,{backgroundColor:p.accent}]}><Text style={{color:"#FFFFFF",fontSize:16,lineHeight:21}}>{asked}</Text></FadeIn>:null}
    {photo?<Card padded={false} style={{alignSelf:"flex-end",width:"72%"}}><Image accessibilityLabel="Photo to read" source={{uri:photo}} style={{height:170,width:"100%",resizeMode:"cover"}}/><Button title="Remove photo" kind="plain" disabled={busy} onPress={()=>setPhoto(undefined)}/></Card>:null}
    {busy&&!result?<FadeIn style={[styles.cove,{backgroundColor:p.card}]}><Muted>Thinking…</Muted></FadeIn>:null}
    {error?<Text accessibilityRole="alert" style={{color:p.danger}}>{error}</Text>:null}
    {result?<FadeIn style={[styles.cove,{backgroundColor:p.card}]}><Text selectable style={{color:p.text,fontSize:16,lineHeight:22}}>{result.summary}</Text>{result.notice?<Muted>{result.notice}</Muted>:null}{result.draft?<View style={[styles.draft,{backgroundColor:p.fill}]}><Text selectable style={{color:p.text,fontSize:15,lineHeight:21}}>{result.draft}</Text></View>:null}</FadeIn>:null}
    {result?.priorities?.length?<Card padded={false}>{result.priorities.map((item,index)=><ListRow key={item.leadId} title={item.leadName} detail={[item.reason,item.nextStep].filter(Boolean).join(" ")} icon={<Avatar name={item.leadName} size={34}/>} last={index===(result.priorities?.length||0)-1} onPress={()=>router.push({pathname:"/lead/[id]",params:{id:String(item.leadId)}})}/>)}</Card>:null}
    {draft&&!saved?<Card style={{gap:4}}><Text style={{color:p.text,fontSize:20,fontWeight:"700"}}>Check before saving</Text>
      {(["name","phone","email","city","state",...documentContactFields,"product","notes"] as const).map(key=><View key={key} style={{gap:5,marginTop:10}}><Muted style={{fontSize:13}}>{key.charAt(0).toUpperCase()+key.slice(1)}</Muted><Field accessibilityLabel={key} value={draft[key]} editable={!busy} onChangeText={value=>setDraft(current=>current?{...current,[key]:value}:current)} keyboardType={key==="phone"?"phone-pad":key==="email"?"email-address":"default"} autoCapitalize={key==="email"?"none":"sentences"} multiline={key==="notes"}/></View>)}
      <View style={{gap:8,marginVertical:14}}><Muted style={{fontSize:13}}>Contact queue</Muted><Segmented value={draft.line==="life"?"life":"home-auto"} onChange={line=>setDraft({...draft,line})} options={[{value:"home-auto",label:"Home & Auto"},{value:"life",label:"Life / Priority"}]}/></View>
      <Button title="Save contact" loading={busy} onPress={()=>void save()}/>
    </Card>:null}
    {saved?<Card padded={false}><ListRow last title="Contact saved" detail="Available in Pacifica on every device" icon={<IconTile ios="checkmark" android="check" color={tileColors.green}/>} onPress={()=>router.push({pathname:"/lead/[id]",params:{id:String(saved)}})}/></Card>:null}
    </ScrollView>
    <View style={styles.composerWrap}>
      <Glass style={styles.composer}>
        <Pressable accessibilityRole="button" accessibilityLabel="Take a photo for Cove" disabled={busy} onPress={()=>void pick(true)} onLongPress={()=>void pick(false)} style={[styles.round,{backgroundColor:p.fill}]}><Icon ios="camera.fill" android="photo_camera" size={17} color={p.text}/></Pressable>
        <TextInput accessibilityLabel="Ask Cove" multiline value={prompt} editable={!busy} onChangeText={setPrompt} placeholder={photo?"Add a note about this photo…":"Ask Cove"} placeholderTextColor={p.muted} selectionColor={p.accent} style={[styles.input,{color:p.text}]}/>
        <PressableScale accessibilityRole="button" accessibilityLabel={photo?"Read photo":"Send"} disabled={busy||(!photo&&!prompt.trim())} onPress={()=>void analyze()} style={[styles.send,{backgroundColor:p.accent}]}><Icon ios="arrow.up" android="arrow_upward" size={17} color="#FFFFFF" weight="bold"/></PressableScale>
      </Glass>
      <Muted style={{fontSize:11.5,textAlign:"center",marginTop:6}}>Photos go to Cove only when you send. Nothing is texted without your review.</Muted>
    </View>
    </KeyboardAvoidingView>
  </Screen>;
}

const suggestions=[
  {title:"Plan my calls",detail:"Who to contact first",prompt:"Which leads should I call first today, and why?",ios:"phone.fill",android:"call",color:tileColors.green},
  {title:"Missed chances",detail:"Stalled opportunities",prompt:"Find stalled opportunities and give me the best next step for each one.",ios:"sparkles",android:"auto_awesome",color:tileColors.orange},
  {title:"Follow-up text",detail:"Friendly and specific",prompt:"Draft a short, natural first follow-up for new leads.",ios:"text.bubble.fill",android:"sms",color:tileColors.blue},
  {title:"Read a card",detail:"Photo to contact",prompt:"",camera:true,ios:"person.crop.rectangle.fill",android:"contact_page",color:tileColors.purple},
];

const styles=StyleSheet.create({
  header:{flexDirection:"row",alignItems:"center",gap:12,paddingHorizontal:16,paddingTop:14,paddingBottom:8},
  headerTitle:{fontSize:20,fontWeight:"700",letterSpacing:-.3},
  close:{width:30,height:30,borderRadius:15,alignItems:"center",justifyContent:"center"},
  thread:{padding:16,gap:12,paddingBottom:24},
  hello:{fontSize:28,fontWeight:"700",letterSpacing:.2,marginTop:8},
  tiles:{flexDirection:"row",flexWrap:"wrap",justifyContent:"space-between",rowGap:12},
  tileCell:{width:"48.4%"},
  tile:{aspectRatio:1.25,borderRadius:24,borderCurve:"continuous",padding:14,justifyContent:"space-between"},
  you:{alignSelf:"flex-end",maxWidth:"82%",paddingHorizontal:14,paddingVertical:9,borderRadius:20,borderBottomRightRadius:6},
  cove:{alignSelf:"flex-start",maxWidth:"92%",padding:14,borderRadius:20,borderBottomLeftRadius:6,gap:8},
  draft:{borderRadius:14,padding:12},
  composerWrap:{paddingHorizontal:12,paddingBottom:Platform.OS==="ios"?24:12,paddingTop:6},
  composer:{flexDirection:"row",alignItems:"flex-end",gap:8,padding:6,borderRadius:26},
  round:{width:36,height:36,borderRadius:18,alignItems:"center",justifyContent:"center"},
  input:{flex:1,fontSize:17,minHeight:36,maxHeight:120,paddingTop:Platform.OS==="ios"?8:6,paddingBottom:6},
  send:{width:36,height:36,borderRadius:18,alignItems:"center",justifyContent:"center"},
});
