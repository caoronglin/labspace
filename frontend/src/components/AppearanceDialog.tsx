import { useState } from 'react';
import { Alert, App, Button, ColorPicker, Flex, Modal, Segmented, Typography, Upload } from 'antd';
import { UploadOutlined } from '@ant-design/icons';
import { useThemeMode, PRIMARY_PRESETS } from '../theme/ThemeContext';
import { prepareBackground, type Appearance } from '../theme/appearance';
export default function AppearanceDialog({open,onClose}:{open:boolean;onClose:()=>void}) {
  const {message}=App.useApp();
  const {appearance,updateAppearance,resetAppearance}=useThemeMode();
  const [loading,setLoading]=useState(false);
  const change=(patch:Partial<Appearance>)=>{
    if(!updateAppearance(patch))message.warning('浏览器存储空间不足或被禁用，偏好可能无法保留。');
  };
  return <Modal title="外观与字体" open={open} onCancel={onClose} width={580}
    footer={<Flex justify="space-between" wrap gap={8}><Button onClick={()=>{if(!resetAppearance())message.warning('无法写入浏览器存储');}}>恢复默认</Button><Button type="primary" onClick={onClose}>完成</Button></Flex>}
    styles={{container:{padding:0},header:{padding:'18px 20px 0'},body:{padding:'16px 20px'}}}>
    <Flex vertical gap={16}>
      <Alert type="info" showIcon title="仅在当前账号、当前浏览器生效" description="背景图片不上传；会自动缩小和去除原图元数据。切换账号不会显示其他账号的图片或偏好。" />
      <Flex vertical gap={5}><Typography.Text strong>显示模式</Typography.Text><Segmented block value={appearance.mode} options={[{value:'auto',label:'跟随系统'},{value:'light',label:'浅色'},{value:'dark',label:'深色'}]} onChange={mode=>change({mode:mode as Appearance["mode"]})}/></Flex>
      <div className="d509-appearance-colors">
        {[['primary','操作主色'],['accent','强调 / 进度色'],['surface','页面底色']].map(([key,label])=>
          <Flex key={key} vertical gap={6}><Typography.Text strong>{label}</Typography.Text>
            <ColorPicker aria-label={label} value={appearance[key as 'primary'|'accent'|'surface']} showText disabledAlpha presets={PRIMARY_PRESETS}
              onChangeComplete={value=>change({[key]:value.toHexString()})}/>
          </Flex>)}
      </div>
      <Flex vertical gap={5}>
        <Typography.Text strong>界面字体</Typography.Text>
        <Segmented block value={appearance.font} options={[{value:'system',label:'系统优先'},{value:'honor',label:'HONOR Sans'}]} onChange={font=>change({font:font as Appearance["font"]})}/>
        <Typography.Text type="secondary">优先使用系统本地字体，缺字时保留 HONOR Sans；荣耀字体版权及许可见 <a href="/fonts/honor-sans/LICENSE.txt" target="_blank" rel="noreferrer">许可文件</a>。</Typography.Text>
      </Flex>
      <Flex vertical gap={5}><Typography.Text strong>界面字号</Typography.Text><Segmented block value={appearance.fontSize} options={[{value:14,label:'标准 14'},{value:15,label:'舒适 15'},{value:16,label:'大字 16'}]} onChange={fontSize=>change({fontSize:fontSize as 14|15|16})}/></Flex>
      <Flex vertical gap={8}><Typography.Text strong>背景图片</Typography.Text>
        {appearance.image&&<img alt="当前背景图片预览" src={appearance.image} style={{width:'100%',height:120,objectFit:'cover',borderRadius:8}}/>}
        <Flex wrap gap={8}><Upload accept=".jpg,.jpeg,.png,.webp" showUploadList={false} beforeUpload={file=>{
          setLoading(true);void prepareBackground(file).then(image=>{
            if(!updateAppearance({image}))message.error('背景图片未保存，浏览器空间不足');
            else message.success('已设置当前账号背景');
          }).catch(e=>message.error(e instanceof Error?e.message:'图片读取失败')).finally(()=>setLoading(false));return false;
        }}><Button loading={loading} icon={<UploadOutlined/>}>选择本地图片</Button></Upload>
        <Button disabled={!appearance.image} onClick={()=>change({image:null})}>清除图片</Button></Flex>
        <Typography.Text type="secondary">JPG、PNG、WebP，最大 8 MiB。背景保留阅读遮罩，不改变正文语义对比色。</Typography.Text>
      </Flex>
    </Flex>
  </Modal>;
}
