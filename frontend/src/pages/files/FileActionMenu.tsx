import { useState } from 'react';
import { Button, Drawer, Menu } from 'antd';
import type { MenuProps } from 'antd';
import { EllipsisOutlined } from '@ant-design/icons';

/** A scrollable action sheet is independent of horizontal table scrolling and
 * timeline/virtualized list geometry, on both wide and narrow screens. */
export default function FileActionMenu({items, compact, link=false}: {
  items: MenuProps['items']; compact: boolean; link?: boolean;
}) {
  const [open,setOpen]=useState(false);
  return <>
    <Button size="small" type={link?'link':'text'} icon={<EllipsisOutlined/>} aria-label="更多操作"
      aria-haspopup="dialog" aria-expanded={open} style={compact?{minWidth:40,minHeight:38}:undefined} onClick={()=>setOpen(true)}/>
    <Drawer title="文件操作" placement={compact?'bottom':'right'} open={open} size={compact?'min(78dvh, 480px)':360} destroyOnHidden
      onClose={()=>setOpen(false)} styles={{body:{padding:8,overflowY:'auto'}}}>
      <Menu mode="inline" selectable={false} items={items} onClick={()=>setOpen(false)}/>
    </Drawer>
  </>;
}
