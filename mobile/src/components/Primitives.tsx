import React, {useRef, useSyncExternalStore} from "react";
import {
  ActivityIndicator,
  Animated,
  Platform,
  PlatformColor,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  useColorScheme,
  View,
  type ColorValue,
  type PressableProps,
  type StyleProp,
  type TextInputProps,
  type TextProps,
  type ViewStyle,
} from "react-native";
import * as Haptics from "expo-haptics";
import {BlurView} from "expo-blur";
import {GlassView, isLiquidGlassAvailable} from "expo-glass-effect";
import {SymbolView, type SymbolViewProps} from "expo-symbols";
import {accents, colors} from "../lib/theme";
import {useWorkspace} from "../state/WorkspaceProvider";

let previewScale:number|null=null;
const scaleListeners=new Set<()=>void>();
export function previewDisplayScale(value:number|null) {previewScale=value;scaleListeners.forEach(listener=>listener())}
const subscribeScale=(listener:()=>void)=>{scaleListeners.add(listener);return ()=>{scaleListeners.delete(listener)}};
export function savedDisplayScale(profile:Record<string,unknown>) {
  const value=profile.displayScale;
  return typeof value==="number"&&Number.isFinite(value)?Math.min(125,Math.max(80,Math.round(value/5)*5)):profile.displaySize==="extra-large"?115:profile.displaySize==="comfortable"?85:90;
}
// The default setting (90%) maps to Apple's standard type sizes; the slider scales around it.
export function useDisplayScale() {
  const { workspace } = useWorkspace();
  const preview=useSyncExternalStore(subscribeScale,()=>previewScale,()=>null);
  return (preview??savedDisplayScale(workspace.profile))/90;
}

export function ScaledText({style,...props}:TextProps) {
  const scale=useDisplayScale(), flat=StyleSheet.flatten(style)||{};
  return <Text {...props} style={[styles.text,style,{fontSize:(typeof flat.fontSize==="number"?flat.fontSize:15)*scale,...(typeof flat.lineHeight==="number"?{lineHeight:flat.lineHeight*scale}:{})}]}/>;
}

export function usePalette() {
  const scheme=useColorScheme();
  const {workspace}=useWorkspace();
  const dark=workspace.profile.appearance==="system"||!workspace.profile.appearance?scheme==="dark":workspace.profile.appearance!=="light";
  const palette=String(workspace.profile.colorPalette||"system");
  const selected=accents[palette]||accents.blue!;
  const devicePalette=palette==="system"&&Platform.OS==="android"&&Number(Platform.Version)>=31;
  const accent:ColorValue=devicePalette?PlatformColor(dark?"@android:color/system_accent1_200":"@android:color/system_accent1_600"):dark?selected.dark:selected.light;
  return {
    dark,
    bg: dark ? colors.darkBg : colors.bg,
    card: dark ? colors.darkCard : colors.card,
    elevated: dark ? colors.darkElevated : colors.card,
    fill: dark ? colors.darkFill : colors.fill,
    text: dark ? colors.darkText : colors.text,
    muted: dark ? colors.darkMuted : colors.muted,
    border: dark ? colors.darkBorder : colors.border,
    green: accent,
    accent,
    greenSoft: devicePalette?PlatformColor(dark?"@android:color/system_accent1_900":"@android:color/system_accent1_50"):dark?"rgba(10,132,255,0.2)":colors.greenSoft,
    danger: dark ? colors.darkDanger : colors.danger,
    warning: dark ? colors.darkWarning : colors.warning,
    success: dark ? colors.darkSuccess : colors.success,
  };
}

// ---------- Motion ----------
// A springy press, like UIKit buttons: shrink on touch, settle with a little bounce.
export function usePressScale(to=.96) {
  const value=useRef(new Animated.Value(1)).current;
  const spring=(toValue:number)=>Animated.spring(value,{toValue,useNativeDriver:true,speed:40,bounciness:toValue===1?8:0}).start();
  return {style:{transform:[{scale:value}]},onPressIn:()=>spring(to),onPressOut:()=>spring(1)};
}
export function PressableScale({children,style,scaleTo=.96,haptic=true,onPress,...props}:Omit<PressableProps,"style"|"children">&{children:React.ReactNode;style?:StyleProp<ViewStyle>;scaleTo?:number;haptic?:boolean}) {
  const press=usePressScale(scaleTo);
  return <Pressable {...props} onPressIn={event=>{press.onPressIn();props.onPressIn?.(event)}} onPressOut={event=>{press.onPressOut();props.onPressOut?.(event)}}
    onPress={event=>{if(haptic)void Haptics.selectionAsync();onPress?.(event)}}>
    <Animated.View style={[style,press.style,props.disabled?{opacity:.45}:null]}>{children}</Animated.View>
  </Pressable>;
}
// Content arrives with a short rise and fade, staggered by index.
export function FadeIn({children,index=0,style}:{children:React.ReactNode;index?:number;style?:StyleProp<ViewStyle>}) {
  const value=useRef(new Animated.Value(0)).current;
  React.useEffect(()=>{Animated.timing(value,{toValue:1,duration:360,delay:Math.min(index,8)*45,useNativeDriver:true}).start()},[value,index]);
  return <Animated.View style={[style,{opacity:value,transform:[{translateY:value.interpolate({inputRange:[0,1],outputRange:[10,0]})}]}]}>{children}</Animated.View>;
}

// ---------- Glass ----------
// iOS 26: real Liquid Glass. Older iOS: system blur material. Android: a frosted fill.
const liquidGlass=Platform.OS==="ios"&&isLiquidGlassAvailable();
export function Glass({children,style,interactive=false,tint}:{children?:React.ReactNode;style?:StyleProp<ViewStyle>;interactive?:boolean;tint?:ColorValue}) {
  const p=usePalette();
  if(liquidGlass)return <GlassView glassEffectStyle="regular" isInteractive={interactive} tintColor={tint} colorScheme={p.dark?"dark":"light"} style={[styles.glass,style]}>{children}</GlassView>;
  if(Platform.OS==="ios")return <BlurView tint={p.dark?"systemChromeMaterialDark":"systemChromeMaterialLight"} intensity={80} style={[styles.glass,styles.glassEdge,{borderColor:p.dark?"rgba(255,255,255,0.12)":"rgba(255,255,255,0.7)"},style]}>{children}</BlurView>;
  return <View style={[styles.glass,styles.glassEdge,{backgroundColor:p.dark?"rgba(44,44,46,0.92)":"rgba(255,255,255,0.94)",borderColor:p.dark?"rgba(255,255,255,0.1)":"rgba(0,0,0,0.06)"},style]}>{children}</View>;
}

// ---------- Icons ----------
// SF Symbols on iPhone, Material Symbols on Android.
export function Icon({ios,android,size=20,color,weight="semibold",style}:{ios:SymbolViewProps["name"]&string;android:string;size?:number;color?:ColorValue;weight?:"regular"|"medium"|"semibold"|"bold";style?:StyleProp<ViewStyle>}) {
  const p=usePalette();
  const name={ios,android} as SymbolViewProps["name"];
  return <SymbolView name={name} size={size} tintColor={color??p.text} weight={Platform.OS==="ios"?weight:undefined} style={[{width:size,height:size},style]}
    fallback={<View style={{width:size,height:size,borderRadius:size/2,backgroundColor:color??p.muted,opacity:.5}}/>}/>;
}
// A rounded-square app icon tile, like iOS Settings.
export function IconTile({ios,android,color,size=30}:{ios:SymbolViewProps["name"]&string;android:string;color:string;size?:number}) {
  return <View style={{width:size,height:size,borderRadius:size*.24,borderCurve:"continuous",backgroundColor:color,alignItems:"center",justifyContent:"center"}}>
    <Icon ios={ios} android={android} size={size*.58} color="#FFFFFF"/>
  </View>;
}

// ---------- Type ----------
export function Title({ children, eyebrow, trailing }: { children: React.ReactNode; eyebrow?: string; trailing?: React.ReactNode }) {
  const p = usePalette();
  const scale = useDisplayScale();
  return <View style={styles.titleRow}>
    <View style={{flex:1,gap:2}}>
      {eyebrow ? <Text style={[styles.eyebrow, { color: p.muted, fontSize: 13 * scale }]}>{eyebrow}</Text> : null}
      <Text accessibilityRole="header" style={[styles.title, { color: p.text, fontSize: 34 * scale, lineHeight: 41 * scale }]}>{children}</Text>
    </View>
    {trailing}
  </View>;
}

export function Muted({ children, numberOfLines, style }: { children: React.ReactNode; numberOfLines?: number; style?: StyleProp<import("react-native").TextStyle> }) {
  const p = usePalette();
  const scale = useDisplayScale();
  return <Text numberOfLines={numberOfLines} style={[styles.muted, { color: p.muted, fontSize: 15 * scale, lineHeight: 20 * scale }, style]}>{children}</Text>;
}

export function SectionHeader({children,action,onAction}:{children:React.ReactNode;action?:string;onAction?:()=>void}) {
  const p=usePalette(),scale=useDisplayScale();
  return <View style={styles.sectionHeader}>
    <Text accessibilityRole="header" style={{color:p.text,fontSize:22*scale,fontWeight:"700",letterSpacing:-.35,flex:1}}>{children}</Text>
    {action&&onAction?<Pressable accessibilityRole="button" hitSlop={10} onPress={onAction}><Text style={{color:p.accent,fontSize:16*scale}}>{action}</Text></Pressable>:null}
  </View>;
}

// ---------- Surfaces ----------
// An inset grouped card (iOS Settings / Health style): one radius, no borders.
export function Card({ children, style, padded=true }: { children: React.ReactNode; style?: StyleProp<ViewStyle>; padded?: boolean }) {
  const p = usePalette();
  const scale=useDisplayScale();
  return <View style={[styles.card, { backgroundColor: p.card, padding:padded?16*scale:0 }, style]}>{children}</View>;
}

// A tappable list row inside a Card: icon tile, title, detail, value and chevron.
export function ListRow({title,detail,value,icon,onPress,last=false,destructive=false,accessory}:{title:string;detail?:string;value?:string;icon?:React.ReactNode;onPress?:()=>void;last?:boolean;destructive?:boolean;accessory?:React.ReactNode}) {
  const p=usePalette(),scale=useDisplayScale();
  const content=<View style={[styles.row,{minHeight:(detail?60:50)*scale}]}>
    {icon}
    <View style={[styles.rowBody,{borderBottomColor:p.border,borderBottomWidth:last?0:StyleSheet.hairlineWidth}]}>
      <View style={{flex:1,gap:2,paddingVertical:10}}>
        <Text numberOfLines={1} style={{color:destructive?p.danger:p.text,fontSize:17*scale,letterSpacing:-.4}}>{title}</Text>
        {detail?<Text numberOfLines={2} style={{color:p.muted,fontSize:14*scale,lineHeight:18*scale}}>{detail}</Text>:null}
      </View>
      {value?<Text numberOfLines={1} style={{color:p.muted,fontSize:17*scale,maxWidth:"45%"}}>{value}</Text>:null}
      {accessory}
      {onPress&&!accessory?<Icon ios="chevron.right" android="chevron_right" size={13} color={p.muted} weight="bold"/>:null}
    </View>
  </View>;
  if(!onPress)return content;
  return <Pressable accessibilityRole="button" accessibilityLabel={[title,detail,value].filter(Boolean).join(", ")} onPress={()=>{void Haptics.selectionAsync();onPress()}}
    style={({pressed})=>({backgroundColor:pressed?p.fill:"transparent"})}>{content}</Pressable>;
}

// Initials in a soft gradient-like circle, like Contacts.
const avatarTones=["#5E5CE6","#0A84FF","#30B0C7","#30D158","#FF9F0A","#FF375F","#BF5AF2","#8E8E93"];
export function Avatar({name,size=44}:{name:string;size?:number}) {
  const clean=(name||"?").trim();
  const initials=clean.split(/\s+/).slice(0,2).map(part=>part[0]||"").join("").toUpperCase()||"?";
  let hash=0;for(const char of clean)hash=(hash*31+char.charCodeAt(0))>>>0;
  const tone=avatarTones[hash%avatarTones.length]!;
  return <View style={{width:size,height:size,borderRadius:size/2,backgroundColor:tone,alignItems:"center",justifyContent:"center",overflow:"hidden"}}>
    <View style={{position:"absolute",top:0,left:0,right:0,height:size/2,backgroundColor:"rgba(255,255,255,0.18)"}}/>
    <Text style={{color:"#FFFFFF",fontSize:size*.4,fontWeight:"600",letterSpacing:.2}}>{initials}</Text>
  </View>;
}

// ---------- Controls ----------
export function Button({
  title,
  kind = "primary",
  loading,
  icon,
  ...props
}: PressableProps & { title: string; kind?: "primary" | "secondary" | "danger" | "plain"; loading?: boolean; icon?: React.ReactNode }) {
  const p = usePalette();
  const scale = useDisplayScale();
  const press = usePressScale(.965);
  const backgroundColor = kind === "primary" ? p.accent : kind === "danger" ? (p.dark?"rgba(255,69,58,0.2)":"rgba(255,59,48,0.12)") : kind === "plain" ? "transparent" : p.fill;
  const textColor = kind === "primary" ? "#FFFFFF" : kind === "danger" ? p.danger : kind === "plain" ? p.accent : p.accent;
  const disabled = Boolean(props.disabled || loading);
  return (
    <Pressable
      {...props}
      onPressIn={event=>{press.onPressIn();props.onPressIn?.(event)}}
      onPressOut={event=>{press.onPressOut();props.onPressOut?.(event)}}
      onPress={event => {
        void Haptics.selectionAsync();
        props.onPress?.(event);
      }}
      disabled={disabled}
      style={state => [
        typeof props.style === "function" ? props.style(state) : props.style,
      ]}
    >
      <Animated.View style={[styles.button, { backgroundColor, minHeight:50*Math.min(scale,1.1), paddingHorizontal:18*scale, opacity: props.disabled ? .4 : 1 }, press.style]}>
        {loading ? <ActivityIndicator color={textColor} /> : <View style={styles.buttonInner}>{icon}<Text numberOfLines={1} style={[styles.buttonText, { color: textColor, fontSize: 17 * scale }]}>{title}</Text></View>}
      </Animated.View>
    </Pressable>
  );
}

export function Field(props: TextInputProps) {
  const p = usePalette();
  const scale = useDisplayScale();
  const flat=StyleSheet.flatten(props.style)||{};
  return <TextInput
    placeholderTextColor={p.muted}
    selectionColor={p.accent}
    {...props}
    style={[styles.field, { backgroundColor: p.fill, color: p.text }, props.style,{fontSize:(typeof flat.fontSize==="number"?flat.fontSize:17)*scale,...(typeof flat.lineHeight==="number"?{lineHeight:flat.lineHeight*scale}:{})}]}
  />;
}

// A search capsule with a magnifying glass, like the iOS search field.
export function SearchField({value,onChangeText,placeholder="Search",label}:{value:string;onChangeText:(value:string)=>void;placeholder?:string;label?:string}) {
  const p=usePalette(),scale=useDisplayScale();
  return <View style={[styles.search,{backgroundColor:p.fill,minHeight:40*scale}]}>
    <Icon ios="magnifyingglass" android="search" size={16} color={p.muted}/>
    <TextInput accessibilityLabel={label||placeholder} value={value} onChangeText={onChangeText} placeholder={placeholder} placeholderTextColor={p.muted}
      selectionColor={p.accent} clearButtonMode="while-editing" autoCorrect={false} returnKeyType="search"
      style={{flex:1,color:p.text,fontSize:17*scale,paddingVertical:8}}/>
  </View>;
}

export function Pill({ children, active = false, tone }: { children: React.ReactNode; active?: boolean; tone?: ColorValue }) {
  const p = usePalette();
  const scale=useDisplayScale();
  const color=tone??(active?p.accent:p.muted);
  return <View style={[styles.pill, { backgroundColor: active ? p.greenSoft : p.fill }]}>
    <Text style={{ color, fontWeight: "600", fontSize: 13*scale }}>{children}</Text>
  </View>;
}

// iOS segmented control.
export function Segmented<T extends string>({options,value,onChange}:{options:Array<{value:T;label:string}>;value:T;onChange:(value:T)=>void}) {
  const p=usePalette(),scale=useDisplayScale();
  return <View accessibilityRole="tablist" style={[styles.segmented,{backgroundColor:p.fill}]}>
    {options.map(option=>{const selected=option.value===value;return <Pressable key={option.value} accessibilityRole="tab" accessibilityState={{selected}}
      onPress={()=>{if(!selected){void Haptics.selectionAsync();onChange(option.value)}}}
      style={[styles.segment,selected&&{backgroundColor:p.dark?"#636366":"#FFFFFF",shadowColor:"#000",shadowOpacity:.12,shadowRadius:4,shadowOffset:{width:0,height:2},elevation:2}]}>
      <Text numberOfLines={1} style={{color:p.text,fontSize:13*scale,fontWeight:selected?"600":"500"}}>{option.label}</Text>
    </Pressable>})}
  </View>;
}

const styles = StyleSheet.create({
  text: { fontSize: 15 },
  titleRow: { flexDirection: "row", alignItems: "flex-end", gap: 12, paddingTop: 6 },
  eyebrow: { fontSize: 13, fontWeight: "600", textTransform: "uppercase", letterSpacing: .2 },
  title: { fontSize: 34, lineHeight: 41, fontWeight: "700", letterSpacing: .37 },
  muted: { fontSize: 15, lineHeight: 20 },
  sectionHeader: { flexDirection: "row", alignItems: "center", gap: 8, marginTop: 10, marginBottom: -2 },
  card: { borderRadius: 26, borderCurve: "continuous", overflow: "hidden" },
  row: { flexDirection: "row", alignItems: "center", gap: 14, paddingLeft: 16 },
  rowBody: { flex: 1, flexDirection: "row", alignItems: "center", gap: 10, paddingRight: 16 },
  glass: { borderRadius: 26, borderCurve: "continuous", overflow: "hidden" },
  glassEdge: { borderWidth: StyleSheet.hairlineWidth },
  button: { minHeight: 50, paddingHorizontal: 18, borderRadius: 999, alignItems: "center", justifyContent: "center" },
  buttonInner: { flexDirection: "row", alignItems: "center", gap: 7 },
  buttonText: { fontSize: 17, fontWeight: "600", letterSpacing: -.4 },
  field: { minHeight: 48, borderWidth: 0, borderRadius: 14, borderCurve: "continuous", paddingHorizontal: 14, fontSize: 17 },
  search: { flexDirection: "row", alignItems: "center", gap: 7, borderRadius: 999, paddingHorizontal: 12 },
  pill: { borderRadius: 999, paddingVertical: 4, paddingHorizontal: 10, alignSelf: "flex-start" },
  segmented: { flexDirection: "row", borderRadius: 999, padding: 3, gap: 2 },
  segment: { flex: 1, minHeight: 32, borderRadius: 999, alignItems: "center", justifyContent: "center", paddingHorizontal: 8 },
});
