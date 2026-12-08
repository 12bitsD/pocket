const RAW_COMMANDS = [
  ['paragraph', '基础', '正文段落', '直接开始写作', 'text',
    'paragraph text duanluo zw body'],
  ['todo', '基础', '待办清单', '可勾选的检查项', 'check',
    'todo task checklist daiban db qingdan list'],
  ['h2', '基础', '二级标题', '小节标题 (##)', 'h2',
    'heading h2 biaoti bt section'],
  ['bullet', '基础', '无序列表', '项目符号列表 (-)', 'list',
    'bullet list liebiao lb ul'],
  ['h1', '基础', '一级标题', '章节大标题 (#)', 'h1',
    'heading h1 biaoti bt title'],
  ['ordered', '基础', '有序列表', '编号列表 (1.)', 'ordered',
    'ordered numbered list liebiao lb ol'],
  ['h3', '基础', '三级标题', '子标题 (###)', 'h3', 'heading h3 biaoti bt'],
  ['quote', '基础', '引用', '文献或引文摘录 (>)', 'quote',
    'quote yinyong yy citation'],
  ['callout', '基础', '提示框', '突出核心结论或注意点', 'callout',
    'callout tishi ts tip note'],
  ['table', '基础', '表格', '对比实验或结构化数据', 'table',
    'table biaoge bg grid'],
  ['divider', '基础', '分割线', '分隔章节 (---)', 'divider',
    'divider hr fenge fgx line'],
  ['code', '学术与图表', '代码块', '带语言标识的代码片段', 'code',
    'code daima dm snippet'],
  ['math', '学术与图表', '数学公式', 'LaTeX 独立公式 ($$)', 'math',
    'math latex gongshi gs equation katex'],
  ['diagram', '学术与图表', 'Mermaid 图表', '流程图、时序图与拓扑',
    'diagram', 'mermaid diagram liucheng lc flow chart'],
  ['html_canvas', '学术与图表', 'HTML 交互画板',
    '可交互的可视化简报或组件', 'canvas',
    'html canvas huaban hb interactive widget'],
  ['whiteboard', '学术与图表', '自由白板', '拖拽节点与连线梳理思路',
    'whiteboard', 'whiteboard board baiban bb excalidraw'],
  ['events', '组件与媒体', '日程 Events',
    '嵌入 Pocket Calendar 日程时间轴', 'calendar',
    'events event calendar schedule richeng rc rili'],
  ['image', '组件与媒体', '上传图片', '插入本地图片、截图或图表', 'image',
    'image picture photo tupian tp upload'],
  ['audio', '组件与媒体', '语音速记', '录制语音笔记并保存', 'mic',
    'audio voice record luyin ly mic']
];

export const SLASH_GROUPS = Object.freeze(['基础', '学术与图表', '组件与媒体']);

export const SLASH_COMMANDS = Object.freeze(
  RAW_COMMANDS.map(([id, group, label, hint, icon, keys]) =>
    Object.freeze({ id, group, label, hint, icon, keys })
  )
);
