// The template is static. Render guide data only through textContent.
export function mountTiming(root, query, openGuide, onBack, account = "guest") {
  root.innerHTML = `<style>
:host{--ink:#26392c;--muted:#68766b;--green:#477449;--line:#dce5d8;--bg:#f4f7f0;--gold:#c89122}*{box-sizing:border-box}:host{margin:0;background:var(--bg);color:var(--ink);font:16px/1.5 system-ui,-apple-system,"Microsoft YaHei",sans-serif}main{max-width:680px;margin:auto;padding:16px 14px 36px}header{padding:4px 2px 14px}small,.hint{color:var(--muted);font-size:13px}h1{font-size:25px;margin:4px 0}p{margin:4px 0}.panel,.crop{background:#fff;border:1px solid var(--line);border-radius:14px;padding:14px}.panel{display:grid;gap:12px}.field{display:grid;gap:5px}label,.fieldTitle{font-weight:600}select,input,button{font:inherit;color:var(--ink);min-height:44px;border-radius:8px}select,input{width:100%;min-width:0;background:#fafcf8;border:1px solid #cbd8c8;padding:8px 10px}button{background:white;border:1px solid #adbfaa;padding:7px 12px;cursor:pointer}.trend,.actions{display:flex;gap:8px}.trend button,.actions button{flex:1}.trend button[aria-pressed=true]{background:#e1eddd;border-color:#6e9369;color:#335c36}.actions .primary{background:var(--green);border-color:var(--green);color:#fff;flex:2}.climate{border-top:1px solid var(--line);padding-top:10px}.climate summary{cursor:pointer;font-weight:600}.two{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:5px}.two label{font-size:14px;font-weight:400}.warn{color:#855d22;font-size:13px}.legend{margin:12px 2px;background:#eaf1e7;border-radius:10px;padding:10px;font-size:13px}.legend summary{cursor:pointer;font-weight:600}.tabs{display:flex;gap:6px;flex-wrap:wrap;margin:12px 0}.tabs button{font-size:13px;min-height:34px;padding:5px 9px;border:1px solid var(--line)}.tabs button.active{background:#e3eddf;border-color:#83a17c}.crop{margin:8px 0}.top{display:flex;justify-content:space-between;align-items:center;gap:8px}.name{font-size:19px;font-weight:700}.rating{text-align:right;white-space:nowrap}.stars{color:var(--gold);font-size:18px;letter-spacing:1px}.stars.zero{color:#9aa29a}.grade,.meta,.details{font-size:13px;color:var(--muted)}.reason{font-size:14px;margin-top:8px}.details{margin-top:8px}.details summary{cursor:pointer}.group{font-weight:600;margin:18px 0 5px}h2{font-size:19px;margin:18px 0 6px}.empty{padding:20px;text-align:center;color:var(--muted)}footer{font-size:14px;color:var(--muted);margin-top:20px}[hidden]{display:none!important}
/* V16 compact mobile form */main{padding:8px 10px 24px}header{padding:0 2px 7px}header small{font-size:11px}.heading{display:flex;align-items:center;justify-content:space-between;gap:6px}.heading h1{font-size:21px;line-height:1.2;margin:3px 0;white-space:nowrap}.dateField{display:flex;align-items:center;gap:4px;font-size:11px;font-weight:400;white-space:nowrap}.dateField input{width:116px;font-size:12px;min-height:32px;padding:3px 4px}.panel{padding:10px;gap:8px;border-radius:12px}.panel .field{gap:3px;min-width:0}.panel .fieldTitle,.panel>.field>label{font-size:14px;line-height:1.3}.panel .hint{font-size:11px;font-weight:400}.panel .two{gap:8px;margin-top:0}.panel .two label{font-size:12px;line-height:1.25}.panel select,.panel input,.panel button{font-size:15px;min-height:40px;padding:5px 8px}.panel .trend,.panel .actions{gap:6px}.panel .climate{padding-top:7px;display:grid;gap:5px}.latrow{display:grid;grid-template-columns:auto 70px minmax(0,1fr) auto;align-items:center;gap:6px}.latrow label{font-size:13px;font-weight:400}.latrow select,.latrow input{min-height:38px}.panel .warn{margin:0}.legend{margin:7px 0;padding:7px 10px;font-size:12px}.panel .hint[hidden]{display:none}.panel #daylightHint{margin:0;line-height:1.3}@media(max-width:350px){.heading h1{font-size:19px}.dateField{flex-direction:column;align-items:flex-end;gap:0}.dateField input{width:112px}.latrow{grid-template-columns:auto 65px minmax(0,1fr) auto;gap:4px}}.panel input::placeholder{color:#a8b2a7;opacity:1}.tabs{gap:4px}.tabs button{padding:5px 7px}.searchBox{display:flex;align-items:center;gap:6px;margin:0 0 8px}.searchBox input{flex:1;min-width:0;font-size:15px;min-height:38px}.searchBox button{min-height:38px;white-space:nowrap;font-size:13px;padding:5px 10px}/* V18: relaxed main page, compact temperature chooser */
main{padding:16px 14px 32px}header{padding:2px 2px 14px}.heading h1{font-size:23px}.panel{padding:14px;gap:12px}.panel .field{gap:5px}.panel .fieldTitle,.panel>.field>label{font-size:15px;line-height:1.4}.panel .hint{font-size:12px}.panel .two{gap:10px}.panel .two label{font-size:13px;line-height:1.3}.panel select,.panel input,.panel button{min-height:44px;padding:7px 9px;font-size:15px}.panel .climate{padding-top:10px;gap:8px}.latrow{gap:8px}.latrow label{font-size:14px}.legend{margin:12px 0;padding:11px 12px;font-size:13px}.tabs{gap:7px;margin:14px 0}.tabs button{min-height:36px;padding:6px 9px}.crop{padding:16px;margin:12px 0}.reason{line-height:1.6;margin-top:9px}.meta,.details{line-height:1.6}.group{margin:20px 0 8px}.tempTrigger{display:flex;align-items:center;justify-content:space-between;width:100%;min-width:0;text-align:left;background:#fafcf8;border:1px solid #cbd8c8;gap:4px}.chevron{color:var(--muted)}#tempDialog{width:min(360px,calc(100% - 24px));max-height:calc(100% - 24px);overflow:auto;margin:auto;padding:12px;border:1px solid var(--line);border-radius:14px;background:white;color:var(--ink)}#tempDialog::backdrop{background:rgba(20,35,23,.4)}.tempHead{display:flex;justify-content:space-between;align-items:center;margin-bottom:8px;gap:8px}.tempHead h2{font-size:16px;line-height:1.3;margin:0}.tempHead button{min-height:32px;min-width:32px;padding:0;font-size:22px;border:0}.tempGrid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:6px}.tempGrid button{font-size:14px;min-height:36px;padding:5px 4px;white-space:nowrap;border-color:#dce5d8;background:#f8faf6}.tempGrid button[aria-pressed=true]{background:#dcebd7;border-color:#78a171;color:#305b31;font-weight:600}@media(max-width:350px){main{padding:12px 10px 28px}.heading h1{font-size:19px}.panel{padding:11px}.tempGrid button{font-size:13px;min-height:34px}}@media(max-height:420px) and (min-width:500px){#tempDialog{width:min(640px,calc(100% - 24px))}.tempGrid{grid-template-columns:repeat(4,minmax(0,1fr))}}/* V19: three future fields and more legible pickers */.three{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr) minmax(0,.92fr);gap:8px}.three label{font-size:13px;line-height:1.3;font-weight:400}.panel .three select,.panel .three button{font-size:14px;padding:6px;min-width:0}.three .tempTrigger{gap:2px;white-space:nowrap}.three .tempTrigger span:first-child{min-width:0}.tempGrid button{font-size:16px;min-height:38px}.tempHead h2{font-size:17px}.latrow{grid-template-columns:auto 94px minmax(0,86px) auto;justify-content:start;gap:8px}.latrow #hemisphere{min-width:94px;padding:7px 9px}.latrow #latitude{width:100%;min-width:0}@media(max-width:350px){.three{gap:5px}.panel .three select,.panel .three button{font-size:13px;padding:5px 3px}.latrow{grid-template-columns:auto 88px minmax(0,68px) auto;gap:5px}.latrow #hemisphere{min-width:88px;padding:5px 6px}.tempGrid button{font-size:15px;min-height:36px}}@media(max-height:420px) and (min-width:500px){.tempGrid button{min-height:34px}}.tabs{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:4px;margin:12px 0 8px}.tabs button{font-size:12px;padding:5px 1px;min-width:0;white-space:nowrap;min-height:36px}.searchBox{margin:0 0 12px}.panel .two select,.panel .two button{font-size:15px}.panel #latitude{font-size:15px}@media(min-width:460px){.tabs button{font-size:14px}}@media(max-width:350px){.tabs{gap:3px}.tabs button{font-size:11px}}/* V23: concise star filters and quieter climate details */.tabs{grid-template-columns:repeat(3,minmax(0,1fr));gap:7px;margin:12px 0 10px}.tabs button{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;padding:8px 4px;min-height:58px;white-space:normal;line-height:1.3}.tabTitle{font-size:15px;font-weight:600}.tabBrief{font-size:12px;font-weight:400;color:var(--muted)}.tabs button.active .tabBrief{color:#385f38}.climateBasis{margin:4px 0 12px;color:var(--muted);font-size:12px;line-height:1.55}.climateBasis summary{cursor:pointer;padding:3px 0;display:list-item}.climateBasis p{font-size:12px;margin:6px 0}.climateBasis p:empty{display:none}.searchBox{margin-bottom:8px}@media(max-width:350px){.tabs{gap:5px}.tabTitle{font-size:14px}.tabBrief{font-size:11px}}/* V24: five levels; compact, subdued expandable explanations */.tabs{grid-template-columns:repeat(6,minmax(0,1fr));gap:7px}.tabs button{grid-column:span 2}.tabs button:nth-child(n+4){grid-column:span 3}.legend{background:transparent;border:0;border-radius:0;padding:0;margin:4px 0;color:var(--muted);font-size:12px;line-height:1.55}.legend summary{font-weight:400;padding:3px 0;cursor:pointer}.legend p{font-size:12px;margin:6px 0}.climateBasis{margin-top:2px}.tabBrief{font-size:12px}@media(max-width:350px){.tabs{gap:5px}.tabBrief{font-size:11px}}/* V25: two compact rows, details after list */.tabs{grid-template-columns:repeat(6,minmax(0,1fr));gap:5px;margin:10px 0 8px}.tabs button{grid-column:span 3;min-height:44px;gap:0;padding:4px 3px;line-height:1.25}.tabs button:nth-child(n+3){grid-column:span 2}.tabTop{display:flex;align-items:center;justify-content:center;white-space:nowrap;gap:0}.tabTitle{font-size:16px;letter-spacing:0;color:#b78a38}.tabCount{font-size:12px;color:var(--muted);font-weight:400}.tabBrief{font-size:12px}.legend{margin-top:14px}.climateBasis{margin-top:2px}@media(max-width:350px){.tabTitle{font-size:15px}.tabCount,.tabBrief{font-size:11px}}/* V26: readable controls, preserve rows */.panel input,.panel select,.panel button,.panel .two select,.panel .two button,.panel #latitude{font-size:16px}.panel .fieldTitle,.panel>.field>label{font-size:16px}.panel .two label,.latrow label{font-size:14px}.panel input::placeholder{color:#a8b2a7}.dateField input{font-size:14px;width:128px}.tempGrid button{font-size:17px}.tempHead h2{font-size:18px}.tabs button{min-height:48px;padding:5px 3px;line-height:1.3}.tabTitle{font-size:17px}.tabCount{font-size:13px}.tabBrief{font-size:14px}.searchBox input{font-size:16px}.searchBox button{font-size:14px}.latrow{grid-template-columns:auto 100px minmax(0,80px) auto}.latrow #hemisphere{min-width:100px}@media(max-width:350px){.panel input,.panel select,.panel button,.panel .two select,.panel .two button,.panel #latitude{font-size:16px}.latrow{grid-template-columns:auto 94px minmax(0,65px) auto;gap:5px}.latrow #hemisphere{min-width:94px}.tabTitle{font-size:16px}.tabCount{font-size:12px}.tabBrief{font-size:13px}.tempGrid button{font-size:16px}.dateField input{font-size:13px;width:118px}}/* V27: larger star filters and crop text */.tabTitle{font-size:18px}.tabCount{font-size:14px}.tabBrief{font-size:15px}.tabs button{min-height:50px;padding:5px 3px}.crop .meta,.crop .grade,.crop .details{font-size:14px;line-height:1.55}.crop .reason{font-size:15px;line-height:1.6}.crop .details p{margin:6px 0 0}.crop .name{font-size:20px}.crop .stars{font-size:19px}@media(max-width:350px){.tabTitle{font-size:17px}.tabCount{font-size:13px}.tabBrief{font-size:14px}}/* V28: stronger star text, larger opened explanations */.tabTitle,.tabBrief,.crop .stars,.crop .grade{font-weight:700}.tabCount{font-weight:600}.legend[open] p,.climateBasis[open] p{font-size:16px;line-height:1.6;margin:8px 0}.crop .details[open] p{font-size:15px;line-height:1.6;margin:7px 0}.legend summary,.climateBasis summary{font-size:13px;font-weight:400}
:host { display:block; }
:host(:not([data-native])) header small:has(#goBack) { display:none; }
#goBack { font:inherit; color:var(--green); padding:4px 0; border:0; background:none; cursor:pointer; }
.crop { cursor:pointer; }
.crop:focus-visible { outline:2px solid var(--green); }
@media(min-width:900px){main{max-width:900px}#list{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;align-items:start}#list .group,#list .empty{grid-column:1/-1}#list .crop{margin:0}}
</style><main><header><small><button id="goBack" type="button">← 种植指引</button></small><div class="heading"><h1>今日适种</h1><label class="dateField" for="date">查询日期<input type="date" id="date" required></label></div></header>
<form id="form" class="panel">
<div class="field"><div class="fieldTitle">近期气温 <span class="hint">（查询日期附近代表性日温）</span></div><div class="two"><div class="field"><label for="recentLow">最低温（℃）</label><input type="number" id="recentLow" required step="any" min="-80" max="65" placeholder="5"></div><div class="field"><label for="recentHigh">最高温（℃）</label><input type="number" id="recentHigh" required step="any" min="-80" max="65" placeholder="10"></div></div></div>
<div class="field"><div class="fieldTitle">未来预计日均气温</div><div class="two"><div class="field"><label for="d30">30天后</label><select id="d30" required></select><button type="button" id="d30Button" class="tempTrigger" aria-haspopup="dialog" aria-expanded="false" hidden><span>请选择</span><span class="chevron" aria-hidden="true">⌄</span></button></div><div class="field"><label for="d60">60天后</label><select id="d60" required></select><button type="button" id="d60Button" class="tempTrigger" aria-haspopup="dialog" aria-expanded="false" hidden><span>请选择</span><span class="chevron" aria-hidden="true">⌄</span></button></div></div></div>
<div id="climate" class="climate"><div class="fieldTitle">本地常年气候 <span class="hint">（必填 · 自动保存）</span></div><div class="two"><div class="field"><label for="low">冬季最低温（℃）</label><input id="low" type="number" required step="any" min="-80" max="65" placeholder="-5"></div><div class="field"><label for="high">夏季最高温（℃）</label><input id="high" type="number" required step="any" min="-80" max="65" placeholder="39"></div></div><div class="latrow"><label for="latitude">种植地纬度</label><select id="hemisphere" aria-label="南北纬"><option value="N">北纬</option><option value="S">南纬</option></select><input id="latitude" type="number" required min="0" max="90" step="any" placeholder="30" aria-label="纬度数值"><span>°</span></div><p id="daylightHint" class="hint" hidden></p></div>
<p id="error" class="warn" hidden role="alert"></p><div class="actions"><button type="button" id="reset">重置</button><button id="submit" class="primary" type="submit">筛选</button></div></form>

<section id="results" hidden><h2>筛选结果</h2><p id="summary" class="hint"></p><div id="tabs" class="tabs"></div><div id="searchBox" class="searchBox"><input id="cropSearch" type="search" placeholder="输入菜名或别名" aria-label="搜索菜名或别名" autocomplete="off"><button id="clearSearch" type="button">清空</button></div><div id="list"></div><details class="legend" id="gradeLegend"><summary>查看星级详细说明</summary><p>★★★★★ 适合种植：生长正常，可适时采收。</p><p>★★★★☆ 采收期偏移：采收时间可能提前或延迟，预计不明显影响食用品质。</p><p>★★★☆☆ 品质下降：能采收，但口感或品质可能受影响。</p><p>★★☆☆☆ 难以采收：植株可能存活，但难以形成正常食用收获。</p><p>★☆☆☆☆ 不宜种植：成活风险较高或当前条件无法成活。</p></details><details id="climateBasis" class="climateBasis"><summary>查看气候判断依据</summary><p id="trendHint" class="hint"></p><p id="events" class="hint"></p></details></section><footer>以下数据为模型估算，并非实测土温或天气预报；实际温度可能存在差异，筛选结果仅供参考。</footer></main><dialog id="tempDialog" aria-labelledby="tempTitle"><div class="tempHead"><h2 id="tempTitle">选择预计气温</h2><button type="button" id="closeTemp" aria-label="关闭">×</button></div><div id="tempGrid" class="tempGrid"></div></dialog>
`;
  let returnState = null;
  const stateKey = "lifespace-timing-return-v28:" + account;
  const climateKey = "lifespace-climate-v1:" + account;

  const fields = [
    "recentLow",
    "recentHigh",
    "low",
    "high",
    "latitude",
    "hemisphere",
    "date",
    "d30",
    "d60",
  ];
  function openPlant(id) {
    const state = {
      filter,
      search: search.value,
      y: window.scrollY,
      expanded: Array.from(root.querySelectorAll("details")).flatMap((d, i) =>
        d.open ? [i] : [],
      ),
      values: Object.fromEntries(fields.map((key) => [key, $(key).value])),
    };
    try {
      sessionStorage.setItem(stateKey, JSON.stringify(state));
    } catch {}
    openGuide(id);
  }

  const bands = [
      ["-20℃以下", -25, -20],
      ["-20～-15℃", -20, -15],
      ["-15～-10℃", -15, -10],
      ["-10～-5℃", -10, -5],
      ["-5～0℃", -5, 0],
      ["0～5℃", 0, 5],
      ["5～10℃", 5, 10],
      ["10～15℃", 10, 15],
      ["15～20℃", 15, 20],
      ["20～25℃", 20, 25],
      ["25～30℃", 25, 30],
      ["30～35℃", 30, 35],
      ["35～40℃", 35, 40],
      ["40℃以上", 40, 45],
    ],
    $ = (id) => root.getElementById(id),
    sels = ["d30", "d60"].map($),
    low = $("low"),
    high = $("high"),
    rl = $("recentLow"),
    rh = $("recentHigh");
  let results = [],
    filter = 5,
    request = 0;
  for (const s of sels) {
    s.add(new Option("请选择温度范围", ""));
    bands.forEach((b, i) => s.add(new Option(b[0], i)));
  }

  const tempDialog = $("tempDialog"),
    tempGrid = $("tempGrid");
  let activeTemp = null;
  function syncTemp(s) {
    const b = $(s.id + "Button");
    if (b)
      b.firstElementChild.textContent =
        s.value === "" ? "请选择" : bands[Number(s.value)][0];
  }
  if (typeof tempDialog.showModal === "function") {
    for (const s of sels) {
      const b = $(s.id + "Button");
      s.required = false;
      s.hidden = true;
      b.hidden = false;
      syncTemp(s);
      b.addEventListener("click", () => {
        activeTemp = s;
        $("tempTitle").textContent =
          (s.id === "d30" ? "30天后" : "60天后") + "预计日均气温";
        tempGrid.replaceChildren();
        for (let i = 0; i < bands.length; i++) {
          const choice = document.createElement("button");
          choice.type = "button";
          choice.textContent = bands[i][0];
          choice.setAttribute("aria-pressed", String(s.value === String(i)));
          choice.onclick = () => {
            s.value = String(i);
            syncTemp(s);
            saveClimate();
            tempDialog.close();
          };
          tempGrid.append(choice);
        }
        b.setAttribute("aria-expanded", "true");
        tempDialog.showModal();
      });
    }
    $("closeTemp").onclick = () => tempDialog.close();
    tempDialog.addEventListener("click", (e) => {
      if (e.target === tempDialog) {
        const r = tempDialog.getBoundingClientRect();
        if (
          e.clientX < r.left ||
          e.clientX > r.right ||
          e.clientY < r.top ||
          e.clientY > r.bottom
        )
          tempDialog.close();
      }
    });
    tempDialog.addEventListener("close", () => {
      if (activeTemp) {
        $(activeTemp.id + "Button").setAttribute("aria-expanded", "false");
        $(activeTemp.id + "Button").focus();
        activeTemp = null;
      }
    });
  }

  function num(el) {
    return el.value.trim() === "" ? null : el.valueAsNumber;
  }
  const latitude = $("latitude"),
    hemisphere = $("hemisphere"),
    date = $("date");
  function today() {
    const d = new Date();
    return (
      d.getFullYear() +
      "-" +
      String(d.getMonth() + 1).padStart(2, "0") +
      "-" +
      String(d.getDate()).padStart(2, "0")
    );
  }
  date.value = today();
  const temperatures = [low, high, rl, rh, ...sels];
  function loadClimate() {
    try {
      const v = JSON.parse(
        localStorage.getItem(climateKey) || "{}",
      );
      for (const el of temperatures) {
        if (typeof v[el.id] !== "string") continue;
        el.value = v[el.id];
        if (!el.validity.valid) el.value = "";
      }
      sels.forEach(syncTemp);
      if (Number.isFinite(v.latitude) && v.latitude >= 0 && v.latitude <= 90)
        latitude.value = v.latitude;
      if (["N", "S"].includes(v.hemisphere)) hemisphere.value = v.hemisphere;
    } catch {}
  }
  function saveClimate() {
    try { sessionStorage.removeItem(stateKey); } catch {}
    try {
      const values = JSON.parse(localStorage.getItem(climateKey) || "{}") || {};
      for (const el of temperatures) {
        if (el.validity.valid || el.validity.valueMissing && !el.validity.badInput)
          values[el.id] = el.value;
      }
      if (latitude.validity.valid || latitude.validity.valueMissing)
        values.latitude = num(latitude);
      values.hemisphere = hemisphere.value;
      localStorage.setItem(climateKey, JSON.stringify(values));
    } catch {}
  }
  loadClimate();
  for (const el of [...temperatures, latitude, hemisphere]) {
    el.addEventListener("input", saveClimate);
    el.addEventListener("change", saveClimate);
  }
  function error(s) {
    $("error").textContent = s;
    $("error").hidden = !s;
  }
  function star(n) {
    return "★".repeat(n) + "☆".repeat(5 - n);
  }
  function elem(tag, cls, txt) {
    const x = document.createElement(tag);
    if (cls) x.className = cls;
    if (txt != null) x.textContent = txt;
    return x;
  }
  const normalize = (s) =>
    String(s ?? "")
      .normalize("NFKC")
      .toLowerCase()
      .replace(/\s+/g, "")
      .trim();
  function matches({ name, aliases }, query) {
    const q = normalize(query);
    return !q || [name, ...aliases].some((n) => normalize(n).includes(q));
  }
  const search = $("cropSearch");
  search.addEventListener("input", render);
  $("clearSearch").onclick = () => {
    search.value = "";
    render();
    search.focus();
  };
  const gradeBrief = [
    "不宜种植",
    "不宜种植",
    "难以采收",
    "品质下降",
    "采收期偏移",
    "适合种植",
  ];
  function render() {
    const tabs = $("tabs");
    tabs.replaceChildren();
    for (const n of [5, 4, 3, 2, 1]) {
      const count = results.filter((x) => x.stars === n).length;
      const active = !normalize(search.value) && filter === n;
      const b = elem("button", active ? "active" : "");
      b.type = "button";
      const top = elem("span", "tabTop");
      top.append(
        elem("span", "tabTitle", "★".repeat(n)),
        elem("span", "tabCount", "（" + count + "）"),
      );
      b.append(top, elem("span", "tabBrief", gradeBrief[n]));
      b.setAttribute(
        "aria-label",
        n + "星，" + gradeBrief[n] + "，" + count + "种",
      );
      b.setAttribute("aria-pressed", String(active));
      b.onclick = () => {
        filter = n;
        search.value = "";
        render();
      };
      tabs.append(b);
    }
    renderList();
  }
  function renderList() {
    const list = $("list");
    list.replaceChildren();
    const querying = !!normalize(search.value);
    const selected = results.filter((x) =>
      querying ? matches(x, search.value) : x.stars === filter,
    );
    if (!selected.length) {
      list.append(
        elem("div", "empty", querying ? "未找到匹配的蔬菜" : "该星级没有蔬菜"),
      );
      return;
    }
    for (const water of [false, true]) {
      const a = selected.filter((x) => x.water === water);
      if (!a.length) continue;
      list.append(
        elem("p", "group", water ? "水生蔬菜 · 空气温度初评" : "陆生蔬菜"),
      );
      for (const x of a) {
        const c = elem("article", "crop"),
          top = elem("div", "top"),
          rating = elem("div", "rating");
        top.append(elem("span", "name", x.name));
        rating.append(
          elem("div", "stars" + (x.stars === 0 ? " zero" : ""), star(x.stars)),
          elem("div", "grade", x.stars + "星 · " + x.label),
        );
        top.append(rating);
        c.append(
          top,
          elem("p", "meta", "食用：" + x.edible.join("、") + " · " + x.cycle),
          elem("p", "reason", x.why),
        );
        {
          const d = elem("details", "details");
          d.append(elem("summary", "", "查看判断依据"));
          for (const line of x.basis) d.append(elem("p", "", line));
          c.append(d);
        }
        c.tabIndex = 0;
        c.setAttribute("aria-label", x.name + "，打开种植指引");
        c.onclick = (event) => {
          if (!event.target.closest("details")) openPlant(x.id);
        };
        c.onkeydown = (event) => {
          if (event.target === c && event.key === "Enter") openPlant(x.id);
        };
        list.append(c);
      }
    }
  }
  $("form").addEventListener("submit", async (e) => {
    e.preventDefault();
    error("");
    const a = num(rl),
      z = num(rh);
    if (!Number.isFinite(a) || !Number.isFinite(z) || a > z) {
      error("请填写有效的最近最低、最高气温。");
      return;
    }
    if (sels.some((s) => s.value === "")) {
      error("请选择30天后和60天后的气温。");
      return;
    }
    const c = {
      low: num(low),
      high: num(high),
      latitude: num(latitude),
      hemisphere: hemisphere.value,
      date: date.value,
    };
    if (![c.low, c.high, c.latitude].every(Number.isFinite)) {
      error("请填写常年最低温、最高温和种植地纬度。");
      return;
    }
    if (c.low > c.high) {
      error("冬季最低温不能高于夏季最高温。");
      return;
    }
    saveClimate();
    const id = ++request;
    $("submit").disabled = true;
    $("submit").textContent = "正在筛选";
    $("results").hidden = true;
    try {
      const params = {
        recentLow: a,
        recentHigh: z,
        d30: Number(sels[0].value),
        d60: Number(sels[1].value),
        ...c,
      };
      const data = await query(params);
      if (id !== request) return;
      results = data.results.map((x) => ({ ...x, label: gradeBrief[x.stars] }));
      filter = results.length ? Math.max(...results.map((x) => x.stars)) : 5;
      search.value = "";
      $("summary").textContent =
        "共评估 " +
        results.length +
        " 种蔬菜，适合种植 " +
        results.filter((x) => x.stars === 5).length +
        " 种，采收期偏移 " +
        results.filter((x) => x.stars === 4).length +
        " 种";
      $("trendHint").textContent =
        data.before +
        "；60天后趋势推断：" +
        ({ up: "升温", stable: "稳定", down: "降温" }[data.trend] || "未确定") +
        "；气候阶段推断：" +
        data.label +
        "。" +
        (data.solar
          ? " 白昼：当前 " +
            data.solar.now +
            " 小时，30天后 " +
            data.solar.d30 +
            " 小时，60天后 " +
            data.solar.d60 +
            " 小时。"
          : "");
      $("events").textContent = data.events
        .map(
          (v) =>
            (v.type === "cold" ? "寒冷低谷" : "高温峰值") +
            "：约第 " +
            v.day +
            " 天" +
            (v.temp === null
              ? "（未填写常年极端温度）"
              : "附近，纳入常年极值 " + v.temp + "℃ 进行风险判断"),
        )
        .join("；");
      $("climateBasis").open = false;
      $("gradeLegend").open = false;
      $("results").hidden = false;
      const restore = returnState;
      returnState = null;
      if (restore) {
        filter = restore.filter;
        search.value = restore.search;
      }
      render();
      if (restore) {
        for (const i of restore.expanded) {
          const d = root.querySelectorAll("details")[i];
          if (d) d.open = true;
        }
        requestAnimationFrame(() => {
          if (id === request) window.scrollTo(0, restore.y);
        });
      }
    } catch (err) {
      if (id === request) error(err.message || "筛选失败，请重试。");
    } finally {
      if (id === request) {
        $("submit").disabled = false;
        $("submit").textContent = "筛选";
      }
    }
  });
  $("reset").onclick = () => {
    returnState = null;
    try { sessionStorage.removeItem(stateKey); } catch {}
    request++;
    rl.value = "";
    rh.value = "";
    date.value = today();
    for (const s of sels) {
      s.value = "";
      syncTemp(s);
    }
    saveClimate();
    $("results").hidden = true;
    error("");
    results = [];
    search.value = "";
    $("submit").disabled = false;
    $("submit").textContent = "筛选";
  };

  $("goBack").onclick = onBack;
  try {
    const saved = sessionStorage.getItem(stateKey);
    if (saved) {
      const state = JSON.parse(saved);
      sessionStorage.removeItem(stateKey);
      for (const key of fields) $(key).value = state.values[key];
      sels.forEach(syncTemp);
      returnState = state;
      queueMicrotask(() => {
        if (request === 0 && returnState) $("form").requestSubmit();
      });
    }
  } catch {
    returnState = null;
  }
  return () => {
    request++;
    root.replaceChildren();
  };
}
