import {toolbarIcon} from './toolbar-icons.js';

// Match the toolbar's 24-unit grid. Letterforms are paths so they keep their
// proportions at inline sizes and don't depend on installed fonts.
const svg=body=>`<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
const page=glyph=>svg(`<path d="M6.5 2.5H14L19.5 8v11.5a2 2 0 0 1-2 2h-11a2 2 0 0 1-2-2v-15a2 2 0 0 1 2-2ZM14 2.5V8h5.5"/><path d="${glyph}"/>`);

const icons=new Map([
 ['chat',['ChatGPT',toolbarIcon('workChat')]],
 ['work',['工作区',toolbarIcon('workCode')]],
 ['gemini',['Gemini',svg('<path d="M12 2.4c1.3 5.8 3.8 8.3 9.6 9.6-5.8 1.3-8.3 3.8-9.6 9.6C10.7 15.8 8.2 13.3 2.4 12 8.2 10.7 10.7 8.2 12 2.4Z"/>')]],
 ['claude',['Claude',svg('<path d="M11 8.9 9.2 3.2M12.8 8.9l1.5-6.4M14.4 9.8l4.1-4.6M15.2 11.2l6.1-1.7M15.2 12.9l5.3 1.6M14.3 14.3l4.5 4.4M12.9 15.2l1.6 5.8M11.1 15.1l-1.7 6.4M9.7 14.3l-4 4.2M8.8 12.9l-6.1 1.8M8.8 11.1l-5.6-1.5M9.6 9.7 5.1 5.5"/>')]],
 ['web',['网页',toolbarIcon('workWeb')]],
 ['folder',['文件夹',toolbarIcon('folder')]],
 ['file',['文件',toolbarIcon('workFile')]],
 ['ppt',['PowerPoint',page('M9.7 18v-7.5h2.9a2.25 2.25 0 1 1 0 4.5H9.7')]],
 ['word',['Word',page('M7.7 10.8 9.6 18l2.4-5.6 2.4 5.6 1.9-7.2')]],
 ['excel',['Excel',page('M9.2 10.8 14.8 18m0-7.2L9.2 18')]],
 ['markdown',['Markdown',svg('<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M5.5 15.2V8.8l3 4 3-4v6.4M17 8.8v6.4m-2.3-2.4 2.3 2.4 2.3-2.4"/>')]],
 ['pdf',['PDF',svg('<rect x="4" y="2.5" width="16" height="19" rx="2.5"/><path stroke-width="1.25" d="M11.1 9.8C9.8 6 13 4.5 12.7 8.1c-.3 4.4-4.8 12.6-5.9 9.1-1-3.2 12.3-5.7 10.3-2.6-1.5 2.3-5.1-2.1-6-4.8Z"/>')]],
 ['image',['图片',svg('<rect x="3" y="4" width="18" height="16" rx="2.5"/><circle cx="8.4" cy="9.3" r="1.6"/><path d="m4 18.9 5-5 2.1 2.1 5.3-5.3 4.6 4.6"/>')]],
 ['source',['代码',svg('<path d="m7.2 7-5 5 5 5M16.8 7l5 5-5 5M14 4 10 20"/>')]],
 ['archive',['压缩包',svg('<rect x="3" y="3.5" width="18" height="17" rx="2.5"/><path d="M10.5 4h1.4m.2 2.8h1.4m-3 2.8h1.4m.2 2.8h1.4"/><rect x="10.5" y="14.5" width="3" height="3.5" rx="1"/>')]],
]);

export const workIconOptions=Array.from(icons,([id,[label]])=>({id,label}));

const extensions=new Map();
for(const [id,suffixes] of Object.entries({
 ppt:'ppt pptx pptm pps ppsx potx key odp',
 word:'doc docx docm dot dotx pages odt rtf',
 excel:'xls xlsx xlsm xlsb csv tsv numbers ods',
 markdown:'md markdown mdown mkdn mdx',
 pdf:'pdf',
 image:'png jpg jpeg webp gif svg heic heif avif bmp tif tiff psd',
 source:'c h cpp hpp cs go java js jsx ts tsx mjs cjs py ipynb rb rs swift kt sh sql css html json yaml yml vue tex',
 archive:'zip 7z rar tar gz bz2 xz tgz zst'
}))for(const suffix of suffixes.split(' '))extensions.set(suffix,id);

function fileIcon(path){
 const suffix=path.match(/\.([a-z0-9]+)$/i)?.[1];
 return extensions.get(suffix?.toLowerCase());
}

// Icons only affect presentation. Never use a site's icon or a manual override
// to decide how to open the address, or interpolate work-link data into SVG.
export function resolveWorkIcon({address='',kind,icon}={}){
 if(icons.has(icon))return icon;
 if(kind==='folder')return 'folder';
 if(kind==='file')return fileIcon(address)||'file';
 if(!address)return kind==='chat'?'chat':kind==='code'?'work':'web';
 let url;
 try{url=new URL(address)}catch{return 'web'}
 if(url.username||url.password)return 'web';
 const {hostname,pathname:path}=url;
 if(url.protocol==='codex:'&&hostname==='threads'&&/^\/[\w-]+$/.test(path))return 'work';
 if(!['https:','http:'].includes(url.protocol))return 'web';
 switch(hostname){
  case 'chatgpt.com':
   if(/^\/g\/[^/]+\/project(?:\/|$)/i.test(path)||/^\/codex(?:\/|$)/i.test(path))return 'work';
   return 'chat';
  case 'chat.openai.com':return 'chat';
  case 'gemini.google.com':return 'gemini';
  case 'g.co':if(path.startsWith('/gemini/'))return 'gemini';break;
  case 'claude.ai':case 'www.claude.ai':case 'claude.com':case 'www.claude.com':return 'claude';
 }
 try{return fileIcon(decodeURIComponent(path))||'web'}catch{return 'web'}
}

export function workIcon(item){
 return icons.get(resolveWorkIcon(item))[1];
}
