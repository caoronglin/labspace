/** Human-facing controls for the observed SnapOtter OpenAPI settings contract. */
export type WorkshopField={name:string;label:string;type:'text'|'number'|'boolean'|'select'|'json'|'object';required:boolean;min?:number;max?:number;integer?:boolean;options?:string[];defaultValue?:unknown;help:string;originalHelp:string;children?:WorkshopField[];advanced:boolean};
const labels:Record<string,string>={
 width:'宽度（像素）',height:'高度（像素）',quality:'输出质量',format:'输出格式',fit:'缩放方式',withoutEnlargement:'避免放大小图',percentage:'缩放比例（%）',
 mode:'处理方式',strip:'移除元数据',title:'标题',artist:'艺术家',album:'专辑',factor:'播放倍率',bitrateKbps:'码率（kbps）',fadeInS:'淡入（秒）',fadeOutS:'淡出（秒）',
 start:'开始',end:'结束',duration:'持续时间',fps:'帧率（帧/秒）',crf:'编码质量',resolution:'分辨率',rotate:'旋转（度）',pages:'页码范围',dpi:'分辨率（DPI）',
 password:'口令',grayscale:'灰度',compress:'压缩',background:'背景方式',crop:'裁剪区域',watermark:'水印',channels:'声道',sampleRate:'采样率',volume:'音量',normalize:'响度标准化',
 brightness:'亮度',contrast:'对比度',saturation:'饱和度',angle:'角度（度）',scale:'缩放倍率',maxWidth:'最大宽度（像素）',maxHeight:'最大高度（像素）',size:'尺寸',level:'强度',encoding:'字符编码',
 delimiter:'分隔符',sheet:'工作表',margin:'页边距',border:'边缘',opacity:'不透明度',color:'颜色',position:'位置',text:'文字内容',pageSize:'纸张规格',orientation:'页面方向',
 columns:'列数',rows:'行数',extendTop:'向上扩展（像素）',extendRight:'向右扩展（像素）',extendBottom:'向下扩展（像素）',extendLeft:'向左扩展（像素）',
 tier:'处理质量',targetSizeKb:'目标体积（KB）',targetSize:'限制输出体积',value:'数值',unit:'单位',language:'识别语言',enhance:'增强文字对比度',engine:'兼容引擎（旧版）',
 collate:'合并为一个文件',kind:'类型',left:'左侧偏移',top:'顶部偏移',prompt:'提示词',alignment:'对齐方式',allCaps:'全大写',amount:'数量',aspectRatio:'宽高比',author:'作者',
 backgroundBox:'文字背景框',backgroundColor:'背景填充色',backgroundType:'背景类型',blendMode:'混合模式',blockSize:'块大小',blue:'蓝色通道',blur:'模糊强度',blurEnabled:'启用模糊',
 blurIntensity:'模糊强度',blurRadius:'模糊半径',borderColor:'边框颜色',borderRadius:'圆角半径',borderWidth:'边框宽度',caseSensitive:'区分大小写',cells:'单元格配置',
 centerX:'中心横坐标',centerY:'中心纵坐标',clearGps:'清除定位信息',colorMode:'颜色模式',colorNoise:'彩色噪声',colorPrecision:'色彩精度',colorize:'启用上色',
 colorizeStrength:'上色强度',colors:'颜色数量或列表',copyright:'版权信息',cornerRadius:'圆角半径',cornerThreshold:'角点阈值',corrections:'修正列表',dateShift:'日期偏移',
 dateTime:'日期时间',dateTimeOriginal:'原始拍摄时间',decontaminate:'移除背景色污染',deepEnhance:'深度增强',defringe:'去除色边',denoise:'降噪',denoiseStrength:'降噪强度',
 detailPreservation:'细节保留',direction:'方向',dither:'抖动处理',durationS:'时长（秒）',edgeRefine:'边缘细化',effect:'效果',effort:'编码计算强度',endS:'结束时间（秒）',
 everyN:'每隔 N 个',exposure:'曝光',extractFormat:'提取格式',extractMode:'提取方式',faceEnhance:'人脸增强',faceEnhancement:'增强人脸细节',facePreset:'人像预设',
 feather:'边缘羽化',fidelity:'保真度',fieldsToRemove:'要移除的字段',filterSpeckle:'去除斑点',flipH:'水平翻转',flipV:'垂直翻转',fontFamily:'字体',fontSize:'字号',
 frame:'帧',frameEnd:'结束帧',frameNumber:'指定帧号',frameStart:'起始帧',frameTitle:'边框标题',gainDb:'增益（dB）',gamma:'Gamma 调整',gap:'间隔（像素）',
 gpsAltitude:'海拔（米）',gpsLatitude:'纬度',gpsLongitude:'经度',gradientAngle:'渐变角度',gradientColor1:'渐变起始色',gradientColor2:'渐变结束色',
 gradientStops:'渐变色位置',green:'绿色通道',gridColumns:'网格列数',highlight:'高光',horizontal:'水平',hue:'色相',imageDescription:'图像说明',intensity:'强度',
 invert:'反转',iptcCity:'城市',iptcCountry:'国家',iptcHeadline:'说明标题',iptcState:'省/州',iptcTitle:'图像标题',keepHeader:'保留表头',keepPitch:'保持音调',
 kernelSize:'处理核大小',keywords:'关键词',keywordsMode:'关键词更新方式',layerDifference:'图层差异',loop:'循环次数',lossless:'无损模式',m1:'起始测量值',m2:'终止测量值',
 makeTransparent:'转为透明',method:'处理方法',minSilenceS:'最短静音（秒）',model:'模型选择',n:'数量',offsetX:'水平偏移',offsetY:'垂直偏移',onlyCenterFace:'只处理中央人脸',
 order:'排列顺序',outputFormat:'输出格式',outputSize:'输出尺寸',ownerPassword:'所有者口令',padColor:'补边颜色',padToSquare:'补齐为正方形',padding:'额外边距',paddingColor:'留白颜色',
 parts:'拆分份数',pathMode:'路径处理方式',pattern:'匹配规则',perSheet:'每个工作表独立输出',precise:'精确模式',preset:'预设',pretty:'美化格式',progressive:'渐进编码',
 protectFaces:'保护人脸',radius:'半径',range:'范围',ratioH:'比例高度',ratioW:'比例宽度',red:'红色通道',region:'区域',removeWatermark:'去除水印',resizeMode:'尺寸模式',
 resizePercent:'缩放（%）',rotation:'旋转角度',roundness:'圆润度',rowsPerFile:'每文件行数',scratchRemoval:'去除划痕',secondsPerImage:'每张图片时长（秒）',segmentS:'分段时长（秒）',
 semitones:'半音数',sensitivity:'灵敏度',setAllDates:'统一设置日期',shadow:'阴影',shadowBlur:'阴影模糊',shadowColor:'阴影颜色',shadowEnabled:'启用阴影',
 shadowOffsetX:'阴影横向偏移',shadowOffsetY:'阴影纵向偏移',shadowOpacity:'阴影不透明度',shadowPreset:'阴影预设',shape:'形状',sharpness:'锐度',sigma:'标准差参数',
 simulationType:'模拟类型',smoothing:'平滑强度',sobelThreshold:'边缘检测阈值',socialPreset:'发布尺寸预设',softness:'柔化强度',software:'软件信息',sourceColor:'原颜色',
 speedFactor:'速度倍率',square:'正方形',startIndex:'起始编号',startS:'开始时间（秒）',strategy:'处理策略',strength:'强度',stripAll:'移除所有元数据',
 stripExif:'移除 EXIF',stripGps:'移除定位',stripIcc:'移除 ICC 色彩信息',stripMetadata:'移除元数据',stripXmp:'移除 XMP',strokeColor:'描边颜色',subject:'主题',
 target:'目标比例',targetColor:'目标颜色',temperature:'色温',templateId:'模板编号',terms:'匹配词',textAlign:'文本对齐',textBoxes:'文字框列表',textColor:'文字颜色',
 textLayout:'文本布局',threshold:'阈值',thresholdDb:'阈值（dB）',tileHeight:'切片高度',tileWidth:'切片宽度',timestamps:'时间点列表',tint:'色调',tolerance:'容差',
 transform:'变换方式',tryHarder:'提高识别力度',userPassword:'打开口令',vertical:'垂直',watermarkOpacity:'水印不透明度',watermarkPosition:'水印位置',watermarkText:'水印文字',
 whiteBalance:'白平衡',x:'横坐标',x1:'起始横坐标',y:'纵坐标',y2:'第二纵坐标',y3:'第三纵坐标',zoom:'缩放倍率',
};
const descriptions:Record<string,string>={
 extendTop:'增加原图上方的画布宽度，单位为像素。',extendRight:'增加原图右侧的画布宽度，单位为像素。',extendBottom:'增加原图下方的画布宽度，单位为像素。',extendLeft:'增加原图左侧的画布宽度，单位为像素。',
 tier:'快速模式耗时较少，高质量模式可能耗时更久。',quality:'较高数值通常保留更多细节，但输出文件更大。',targetSizeKb:'指定期望的输出体积，上游会尝试匹配。',percentage:'例如 50 表示缩为原图一半。',
 format:'选择需要的文件格式；自动表示由工具决定。',fit:'决定图片如何适配目标尺寸。',withoutEnlargement:'输入图片较小时避免插值放大。',
 language:'选择图片或文档中的文字语言；自动模式由识别服务判断。',pages:'全部填 all；连续页例如 1-3；离散页例如 1,3,5。',
 enhance:'提高局部对比度，辅助文字识别。',targetSize:'可选的目标输出体积；同时填写数值与单位。',collate:'开启后合并到单个输出文件，否则逐个生成。',
};
const baseKeys=new Set(['mode','width','height','percentage','resizePercent','left','top','unit','extendTop','extendRight','extendBottom','extendLeft','targetSizeKb','quality','pages','language','startS','endS','durationS','text','color','background','format','outputFormat','pageSize','orientation','target','password','ownerPassword','userPassword','pattern','rowsPerFile','factor','speedFactor','threshold','direction','angle','rotation','resolution','fit']);
const advancedKeys=new Set(['engine','tier','effort','model','lossless','progressive','stripMetadata','dither','crf','colors','denoiseStrength','targetSize','templateId']);
export const optionLabel=(value:string)=>({auto:'自动',fast:'快速',balanced:'均衡',high:'高质量',best:'最佳质量',quality:'按质量',targetSize:'按目标体积',contain:'完整包含',cover:'填满并裁剪',fill:'拉伸填满',inside:'在范围内缩放',outside:'覆盖目标尺寸',portrait:'纵向',landscape:'横向',original:'保持原始',light:'轻度',strong:'较强',all:'全部',zh:'中文',en:'英文',ja:'日语',ko:'韩语',de:'德语',fr:'法语',es:'西班牙语',transparent:'透明',color:'纯色',blur:'模糊',custom:'自定义',px:'像素',percent:'百分比'} as Record<string,string>)[value]??value;
export function parseWorkshopFields(hint:string,toolId=''):WorkshopField[]{
 const out:WorkshopField[]=[],seen=new Set<string>();let parent:WorkshopField|undefined;
 for(const line of hint.split(/\r?\n/)){
  const m=line.match(/^(\s*)[-*]\s*`([^`]+)`\s*\(([^)]*)\)\s*(?:[-–—]\s*(.*))?$/);if(!m)continue;
  const [,indent,name,meta,desc='']=m;
  const nested=indent.length>0&&parent?.type==='object';
  if(!nested&&seen.has(name))continue;
  if(/deprecated/i.test(meta))continue;
  const def=meta.match(/default\s+("[^"]*"|'[^']*'|[^,)]+)/i)?.[1]?.trim().replace(/^['"]|['"]$/g,'');
  const one=desc.match(/One of:\s*(.+?)(?:\.\s|$)/i)?.[1];
  const options=one?.replace(/\.\s*$/,'').split(',').map(s=>s.trim().replace(/^['"]|['"]$/g,'')).filter(Boolean);
  const numeric=/number|integer/i.test(meta),required=/\brequired\b/i.test(meta);
  const type:WorkshopField['type']=options?.length?'select':/boolean/i.test(meta)?'boolean':numeric?'number':/object/i.test(meta)?'object':/array/i.test(meta)?'json':'text';
  const range=meta.match(/(?:number|integer)\s+(-?\d+(?:\.\d+)?)\s*[-–]\s*(-?\d+(?:\.\d+)?)/i);
  const min=range?Number(range[1]):(meta+' '+desc).match(/(?:>=|\bmin(?:imum)?\s*)\s*(-?\d+(?:\.\d+)?)/i);
  const max=range?Number(range[2]):(meta+' '+desc).match(/(?:<=|\bmax(?:imum)?\s*)\s*(-?\d+(?:\.\d+)?)/i);
  const minNum=typeof min==='number'?min:min?Number(min[1]):undefined,maxNum=typeof max==='number'?max:max?Number(max[1]):undefined;
  const advanced=!required&&(!baseKeys.has(name)||advancedKeys.has(name)||(toolId==='ai-canvas-expand'&&!name.startsWith('extend')));
  const defaultValue=def===undefined?undefined:type==='boolean'?def.toLowerCase()==='true':type==='number'&&Number.isFinite(Number(def))?Number(def):def;
  const label=labels[name]??('扩展设置（'+name+'）');
  const bounds=[minNum===undefined?'':`最小 ${minNum}`,maxNum===undefined?'':`最大 ${maxNum}`].filter(Boolean).join('，');
  const field:WorkshopField={name,label,type,required,options,defaultValue,min:minNum,max:maxNum,integer:/integer/i.test(meta),help:[descriptions[name],bounds].filter(Boolean).join('；')|| (type==='json'?'请输入符合下方接口说明的结构化数据。':''),originalHelp:desc,advanced:advanced||!labels[name]};
  if(nested){parent!.children=parent!.children??[];parent!.children.push(field)}else{seen.add(name);out.push(field);parent=field}
 }
 return out;
}
export function fieldDefaults(fields:WorkshopField[]):Record<string,unknown>{
 return Object.fromEntries(fields.filter(f=>f.defaultValue!==undefined&&f.type!=='object').map(f=>[f.name,f.defaultValue]));
}
function normalizeValue(f:WorkshopField,value:unknown):unknown {
 if(value===undefined||value===null||value==='')return undefined;
 if(f.type==='number'){
  if(typeof value!=='number'||!Number.isFinite(value)||(f.integer&&!Number.isInteger(value))||(f.min!==undefined&&value<f.min)||(f.max!==undefined&&value>f.max))throw Error(`${f.label}超出允许范围`);
 }
 if(f.type==='select'&&!f.options?.includes(String(value)))throw Error(`${f.label}选项无效`);
 if(f.type==='object'&&f.children?.length){
  if(typeof value!=='object'||Array.isArray(value))throw Error(`${f.label}要求结构化对象`);
  if(!f.required&&!Object.values(value as Record<string,unknown>).some(v=>v!==undefined&&v!==null&&v!==''))return undefined;
  const next=normalizeFields(f.children,value as Record<string,unknown>,true);return Object.keys(next).length?next:undefined;
 }
 if((f.type==='json'||f.type==='object')&&typeof value==='string'){
  try{return JSON.parse(value)}catch{throw Error(`${f.label}格式不正确，请填写有效 JSON`)}
 }
 return value;
}
function normalizeFields(fields:WorkshopField[],values:Record<string,unknown>,nested=false):Record<string,unknown>{
 const obj:Record<string,unknown>={};
 for(const f of fields){
  if(!nested&&((values.mode==='quality'&&f.name==='targetSizeKb')||(values.mode==='targetSize'&&f.name==='quality')))continue;
  const value=normalizeValue(f,values[f.name]);
  if(value===undefined&&f.required)throw Error(`请填写${f.label}`);
  if(value!==undefined)obj[f.name]=value;
 }
 return obj;
}
export function buildWorkshopSettings(fields:WorkshopField[],values:Record<string,unknown>,toolId:string,raw=''):Record<string,unknown>{
 const result=normalizeFields(fields,values);
 if(toolId==='ai-canvas-expand'&&!['extendTop','extendRight','extendBottom','extendLeft'].some(name=>Number(result[name]??0)>0))throw Error('请至少指定一个方向的扩展像素');
 if(toolId==='compress'||toolId==='compress-pdf'){
  if(result.mode==='targetSize'&&!(Number(result.targetSizeKb)>0))throw Error('目标文件体积必须大于 0 KB');
 }
 if(toolId==='resize'){
  if(!(Number(result.width)>0||Number(result.height)>0||Number(result.percentage)>0))throw Error('请选择缩放比例，或填写目标宽度/高度');
  if(Number(result.percentage)>0){delete result.width;delete result.height}
 }
 if(raw.trim()){
  let extra:unknown;try{extra=JSON.parse(raw)}catch{throw Error('高级参数不是有效的 JSON')}
  if(!extra||typeof extra!=='object'||Array.isArray(extra))throw Error('高级参数必须是 JSON 对象');
  for(const [k,v] of Object.entries(extra as Record<string,unknown>)){if(k==='__proto__'||k==='constructor'||k==='prototype'||k in result)throw Error('高级参数不能覆盖已有设置');result[k]=v;}
 }
 return result;
}
export function workshopTask(id:string):string{
 if(/-to-|convert|base64|json|xml|yaml|epub/i.test(id))return '格式转换';
 if(/merge|split|collage|stitch|zip|bundle|sprite|compose/i.test(id))return '合并与拆分';
 if(/compress|resize|crop|pad|optimize|trim|rotate|aspect|scale/i.test(id))return '尺寸与压缩';
 if(/ocr|extract|transcribe|subtitle|info|barcode|qr|histogram|palette|metadata|identify|read|duplicates/i.test(id))return '识别与提取';
 if(/ai-|background|enhance|restore|noise|blur|colorize|face|watermark|sharpen/i.test(id))return '增强与修饰';
 return '编辑与其他';
}
