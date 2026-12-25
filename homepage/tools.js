/* 教材清單：以後新增教材，只要改這個檔案。
   一、把教材的畫面圖片放進 img 資料夾。
   二、複製下面任何一段 { ... }，貼在同一分類的後面，再改內容。

   id     網址代號，只用英文和連字號，不可重複（網址會是 homepage/#id）
   cat    分類的代號，對應下面 CATEGORIES 的 id
   name   教材名稱
   q      課前提問；\n 代表換行，每行最好不超過 6 個字
   desc   一句說明
   link   教材位置（相對於這個資料夾，上網和隨身碟都能用）
   lesson 對應的複習課程（可省略）
   img    圖幅風格的畫面
   stage  大舞台風格的畫面設定（可省略，省略時用 img 鋪滿）
          img 圖片、x 左邊起點、y 上下位移、w 寬、h 高、bg 底色 */
var CATEGORIES = [
  { id: 'course', name: '課程與複習', color: '#8FD0F0' },
  { id: 'map', name: '位置與地圖', color: '#86DDD3' },
  { id: 'land', name: '地形、板塊與水文', color: '#B4E08C' },
  { id: 'climate', name: '氣候與人文', color: '#FFDF6B' },
  { id: 'game', name: '遊戲與評量', color: '#FFB98A' },
  { id: 'local', name: '在地踏查', color: '#F7A9B8' }
];

/* 打開網站時先出現的教材 */
var FIRST_TOOL = 'plate-globe';

var COURSE = '../geo-course/index.html';
var TOOLS = [
  { id: 'geo-course', cat: 'course', name: '地理差異化互動式學習', q: '今天要去\n哪一洲？',
    desc: '從世界地圖點進各洲，複習每一課的重點。', link: COURSE,
    img: 'img/course.webp', stage: { x: '36%', w: '60%', h: '440px', bg: '#FAF5EC' } },
  { id: 'geo-atlas', cat: 'course', name: '地理地圖集', q: '藏寶圖上\n有哪些島？',
    desc: '點開島嶼，看會動的地形、氣候和聚落。', link: '../geo-atlas/index.html',
    img: 'img/atlas.webp' },

  { id: 'global-anchor', cat: 'map', name: '全球空間錨點', q: '我在地球的\n哪裡？',
    desc: '拖動經線和緯線，找出城市的絕對位置。', link: '../global-anchor/index.html',
    lesson: { name: '認識位置與地圖', link: COURSE + '#/l/location-map/taiwan' },
    img: 'img/anchor.webp', stage: { x: '34%', w: '64%', h: '440px', bg: '#D3E9F8' } },

  { id: 'plate-globe', cat: 'land', name: '板塊地函模擬器', q: '板塊往\n哪裡移動？',
    desc: '轉動地球，觀察板塊、地震和火山。', link: '../plate-globe/index.html',
    lesson: { name: '臺灣的地形', link: COURSE + '#/l/taiwan-landform/taiwan' },
    img: 'img/plate.webp', stage: { img: 'img/plate-wide.webp', x: '17%', y: '-14px', bg: '#050911' } },
  { id: 'terrain', cat: 'land', name: '地形觀察系統', q: '等高線怎麼\n變成山？',
    desc: '把立體地形和等高線疊在一起看。', link: '../geo-course/tools/terrain/index.html#model=ridge-valley',
    lesson: { name: '臺灣的地形', link: COURSE + '#/l/taiwan-landform/taiwan' },
    img: 'img/terrain.webp', stage: { img: 'img/terrain-wide.webp', x: '14%', y: '-20px', bg: '#ECE7DE' } },
  { id: 'river-sim', cat: 'land', name: '江河流域模擬器', q: '河流\n怎麼長大？',
    desc: '調整坡度和雨量，看水系慢慢形成。', link: '../river-sim/index.html',
    lesson: { name: '水文', link: COURSE + '#/l/hydrology/taiwan' },
    img: 'img/river.webp', stage: { img: 'img/river-wide.webp', x: '24%', y: '-40px', bg: '#0F1A1D' } },

  { id: 'climate-chart', cat: 'climate', name: '氣候圖製作', q: '這座城市\n何時下雨？',
    desc: '輸入氣溫和雨量，畫出城市的氣候圖。', link: '../geo-course/tools/climate/index.html',
    lesson: { name: '天氣與氣候', link: COURSE + '#/l/weather-climate/taiwan' },
    img: 'img/climate.webp', stage: { x: '37%', y: '6px', w: '55%', h: '436px', bg: '#E2F1FA' } },
  { id: 'wind-current', cat: 'climate', name: '風帶與洋流模擬器', q: '黑潮要\n流去哪裡？',
    desc: '轉動地球，看風帶、季移和洋流怎麼走。', link: '../wind-current/index.html',
    img: 'img/wind.webp', stage: { img: 'img/wind-wide.webp', x: '36%', y: '0px', w: '64%', h: '450px', bg: '#E4F2FA' } },

  { id: 'geo-explore', cat: 'game', name: '星願群島 探險模式', q: '今天要登上\n哪座島？',
    desc: '走進十一張地圖，調查地形，回答怪物的問題。', link: '../geo-explore/index.html',
    img: 'img/explore.webp' },
  { id: 'island-quiz', cat: 'game', name: '星願群島：水晶奇緣', q: '你能點亮\n幾座島？',
    desc: '選一座島闖關練習，或參加指定的評量。', link: '../island-quiz/index.html',
    img: 'img/quiz.webp', stage: { img: 'img/quiz-wide.webp', x: '8%', y: '-70px', bg: 'linear-gradient(#92E4F6,#9CE2F3 45%)' } },

  { id: 'paper-tour', cat: 'local', name: '紙上府城東', q: '學校附近\n有什麼故事？',
    desc: '走進紙雕街區，認識學校周邊的文化景點。', link: '../paper-tour/index.html',
    img: 'img/paper.webp', stage: { img: 'img/paper-wide.webp', x: '14%', y: '-56px', bg: 'linear-gradient(#D1DAC5,#D8E0CB 50%,#CDD6C1)' } }
];
