(() => {
  "use strict";

  const storageKey = "woodcalc.family.trips.v1";
  const $ = id => document.getElementById(id);
  const ids = ["lengthM", "diameterCm", "widthCm", "thicknessCm", "quantity", "price"];
  const dims = {log: ["lengthM", "diameterCm"], board: ["lengthM", "widthCm", "thicknessCm"], pole: ["lengthM", "diameterCm"]};
  const labels = {lengthM:"长度", diameterCm:"小头检尺径", widthCm:"宽度", thicknessCm:"厚度", quantity:"根数", price:"单价"};
  const kindNames = {log:"原木", board:"板材 / 方木", pole:"中央径原条"};
  const volumeFormat = new Intl.NumberFormat("zh-CN", {maximumFractionDigits:10});
  const moneyFormat = new Intl.NumberFormat("zh-CN", {minimumFractionDigits:2, maximumFractionDigits:2});
  const priceFormat = new Intl.NumberFormat("zh-CN", {minimumFractionDigits:2, maximumFractionDigits:20});
  const countFormat = new Intl.NumberFormat("zh-CN", {maximumFractionDigits:0});
  let kind = "log";
  let editing = null;
  let feedbackTimer = 0;
  let saving = false;
  let draftDirty = false;
  let readBlocked = false;

  function key() {
    return globalThis.crypto?.randomUUID?.() || Date.now().toString(36) + Math.random().toString(36).slice(2);
  }
  function truck(number) {
    return {id:key(), number, date:new Date().toISOString(), entries:[], lastChange:null};
  }
  function fresh() {
    const item = truck(1);
    return {version:1, active:item.id, trucks:[item]};
  }
  function readStore() {
    const raw = localStorage.getItem(storageKey);
    if (raw === null) return null;
    const value = JSON.parse(raw);
    if (value.version !== 1 || !Array.isArray(value.trucks) || !value.trucks.every(t => typeof t.id === "string" && Number.isInteger(t.number) && Array.isArray(t.entries)) || !value.trucks.some(t => t.id === value.active)) {
      throw Error("木料记录格式异常。");
    }
    return value;
  }
  let data;
  try {
    data = readStore();
    if (!data) {
      data = fresh();
      localStorage.setItem(storageKey, JSON.stringify(data));
    }
  }
  catch {
    readBlocked = true;
    data = fresh();
    $("storage-alert").textContent = "现有车次记录无法读取，已暂停记账。请保持此页和应用数据，检查设备存储后再打开。";
    $("storage-alert").hidden = false;
  }
  const active = () => data.trucks.find(t => t.id === data.active);
  window.canApplyTimberUpdate = () => !saving && !draftDirty && !editing && !$("sheet").open;
  const day = d => new Date(d).toLocaleDateString("zh-CN",{year:"numeric",month:"numeric",day:"numeric"});

  function status(message) {
    clearTimeout(feedbackTimer);
    $("feedback").textContent = message;
    feedbackTimer = setTimeout(() => { $("feedback").textContent = ""; }, 3300);
  }
  function formError(message, field) {
    $("form-error").textContent = message;
    $("form-error").hidden = !message;
    if (field) {
      $(field).setAttribute("aria-invalid","true");
      $(field).focus();
    }
  }
  function validate() {
    const fields = [...dims[kind], "quantity", "price"];
    const input = {kind};
    for (const field of fields) {
      const raw = $(field).value.trim().replace(/[０-９．]/g, s => String.fromCharCode(s.charCodeAt(0) - 65248));
      if (!raw && field === "price") { input.price = null; continue; }
      if (!raw || !/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(raw)) {
        const label = field === "diameterCm" ? $("diameter-title").textContent : labels[field];
        throw Object.assign(Error("请输入有效的" + label + "。"), {field});
      }
      const n = Number(raw);
      if (!Number.isFinite(n) || (field === "price" ? n < 0 : n <= 0) || (field === "quantity" && !Number.isSafeInteger(n))) {
        throw Object.assign(Error(field === "quantity" ? "根数须填大于零的整数。" : labels[field] + "超出可计算范围。"), {field});
      }
      input[field] = n;
    }
    if (!window.WoodCalc?.calculate) throw Error("计算程序尚未载入，请重新打开页面。");
    const {volume, unitVolume, amount} = window.WoodCalc.calculate(input);
    if (!Number.isFinite(volume) || !Number.isFinite(unitVolume) || (input.price !== null && !Number.isFinite(amount))) throw Error("计算结果超出范围，请核对输入。");
    return {...input,volume,unitVolume,amount:input.price === null ? null : amount};
  }
  function preview() {
    try { $("preview-value").textContent = volumeFormat.format(validate().volume) + " 方"; }
    catch { $("preview-value").textContent = "—"; }
  }
  function selectKind(next) {
    kind = next;
    document.querySelectorAll("[data-kind]").forEach(b => b.setAttribute("aria-pressed", String(b.dataset.kind === next)));
    for (const [field,visible] of [["diameterCm",next !== "board"],["widthCm",next === "board"],["thicknessCm",next === "board"]]) {
      $(field).closest("label").hidden = !visible;
      $(field).disabled = !visible;
    }
    $("diameter-title").textContent = next === "pole" ? "中央检尺径" : "小头检尺径";
    $("method-hint").textContent = {log:"填检尺长和小头检尺径，1 方 = 1 立方米。",board:"按长 × 宽 × 厚计算。长度填米，宽和厚填厘米。",pole:"中央径法适用于东北、内蒙古等林区的原条。填检尺长中点的检尺径，梢端短径须小于检尺长的 1%。"}[next];
    formError(""); preview();
  }
  function endEdit(clear) {
    editing = null;
    $("form-title").textContent = "记一笔";
    $("submit").textContent = "记入本车";
    $("cancel-edit").hidden = true;
    if (clear) {
      $("wood-form").reset();
      $("lengthM").value=data.defaults?.[kind]?.lengthM ?? "";
      $("price").value=data.defaults?.[kind]?.price ?? "";
      selectKind(kind);
    }
    ids.forEach(id => $(id).removeAttribute("aria-invalid"));
    draftDirty=false;
    formError(""); preview();
  }
  function outputs(entries) {
    let count = 0, volume = 0, cents = 0, priced = 0;
    for (const e of entries) {
      count += e.quantity; volume += e.volume;
      if (e.amount !== null) { cents += Math.round(e.amount * 100); priced++; }
    }
    return {count,volume,amount:cents / 100,priced};
  }
  function elt(tag, text, cls) {
    const e = document.createElement(tag);
    if (text !== undefined) e.textContent = text;
    if (cls) e.className = cls;
    return e;
  }
  function button(text, cls, action) {
    const b = elt("button",text,cls);
    b.type = "button";
    b.addEventListener("click",action);
    return b;
  }
  function details(e) {
    if (e.kind === "board") return "长 " + e.lengthM + " 米 · 宽 " + e.widthCm + " 厘米 · 厚 " + e.thicknessCm + " 厘米";
    return "长 " + e.lengthM + " 米 · " + (e.kind === "pole" ? "中央径 " : "小头径 ") + e.diameterCm + " 厘米";
  }
  function draw() {
    const t = active(), total = outputs(t.entries);
    $("truck-no").textContent = "第 " + t.number + " 车";
    $("truck-date").textContent = day(t.date);
    $("total-volume").textContent = volumeFormat.format(total.volume);
    $("total-count").textContent = countFormat.format(total.count);
    $("total-price-label").textContent = total.priced && total.priced !== t.entries.length ? "已计价小计" : "金额";
    $("total-price").textContent = total.priced ? moneyFormat.format(total.amount) : "—";
    $("money-unit").hidden = !total.priced;
    $("line-count").textContent = t.entries.length + " 笔";
    $("empty").hidden = Boolean(t.entries.length);
    const nodes = document.createDocumentFragment();
    // Newest rows first; the ordinal is its chronological position in the truck.
    for (let i=t.entries.length-1; i>=0; i--) {
      const e=t.entries[i], li=elt("li"), header=elt("div",undefined,"entry-head");
      header.append(elt("strong",(i+1) + ". " + kindNames[e.kind] + " · " + e.quantity + " 根"),elt("b",volumeFormat.format(e.volume) + " 方"));
      li.append(header,elt("p",details(e),"entry-spec"),elt("p",e.amount === null ? "未计价" : "单价 " + priceFormat.format(e.price) + " 元/方 · " + moneyFormat.format(e.amount) + " 元","entry-cost"));
      const acts=elt("div",undefined,"row-actions");
      acts.append(button("修改","row-btn",() => beginEdit(e.id)),button("删除","row-btn danger",() => askDelete(e.id)));
      li.append(acts);nodes.append(li);
    }
    $("entries").replaceChildren(nodes);
    $("undo").hidden = !t.lastChange;
    if (t.lastChange) {
      const ch=t.lastChange;
      const label = !ch.after ? "删除" : !ch.before ? "记入" : "修改";
      $("undo").textContent = (ch.undone ? "重做" : "撤销") + label;
    }
    $("submit").disabled = readBlocked;
  }

  // Re-read inside the lock so two open windows can add to the same truck safely.
  async function commit(expectedTruck, update, complete) {
    if (saving || readBlocked) return;
    saving = true;
    try {
      function save() {
        const latest = readStore() || JSON.parse(JSON.stringify(data));
        if (latest.active !== expectedTruck) throw Error("另一窗口已切换车次，请重新选择后再记入。");
        const t = latest.trucks.find(item => item.id === expectedTruck);
        update(latest,t);
        localStorage.setItem(storageKey,JSON.stringify(latest));
        data = latest;
      }
      if (navigator.locks?.request) await navigator.locks.request(storageKey,save);
      else save();
      if (complete) complete();
      draw();
    } catch (e) {
      const msg = (e.name === "QuotaExceededError" || e.name === "SecurityError") ? "设备未能保存记录，请检查可用存储及浏览器设置，再重试。" : e.message || "保存失败，请重试。";
      $("storage-alert").textContent = msg;
      $("storage-alert").hidden = false;
      try { const current=readStore(); if (current) { data=current; draw(); } } catch { /* Keep the last readable view. */ }
      return;
    } finally { saving=false; }
    $("storage-alert").hidden = true;
  }
  function record(t, i, before, after) {
    t.entries.splice(i,before ? 1 : 0,...(after ? [after] : []));
    t.lastChange={index:i,before:before || null,after:after || null,undone:false};
  }
  $("wood-form").addEventListener("submit",ev => {
    ev.preventDefault();
    if (saving || readBlocked) return;
    let v;
    try { v=validate(); }
    catch (err) { formError(err.message,err.field);return; }
    const edit=editing;
    const item={...v,id:edit ? edit.id : key()};
    commit(data.active,(latest,t) => {
      latest.defaults ||= {};
      latest.defaults[kind]={lengthM:item.lengthM,price:item.price};
      if (!edit) { record(t,t.entries.length,null,item);return; }
      const i=t.entries.findIndex(e => e.id === edit.id);
      if (i<0 || JSON.stringify(t.entries[i]) !== edit.stamp) throw Error("这一笔已变动，请重新选择后修改。");
      record(t,i,t.entries[i],item);
    },() => {
      endEdit(Boolean(edit));
      if (!edit) { $("quantity").value=""; preview(); }
      status(edit ? "已保存修改" : "已记入第 " + active().number + " 车");
    });
  });
  function beginEdit(id) {
    const e=active().entries.find(item => item.id===id);
    if (!e) return;
    editing={id,stamp:JSON.stringify(e)};
    selectKind(e.kind);
    ids.forEach(id => { $(id).value=e[id] ?? ""; });
    $("form-title").textContent="修改这一笔";
    $("submit").textContent="保存修改";
    $("cancel-edit").hidden=false;
    preview(); $("entry-section").scrollIntoView({block:"start"});
  }
  function closeSheet() { if ($("sheet").open) $("sheet").close(); }
  function sheet(title,...content) {
    $("sheet-title").textContent=title;
    $("sheet-content").replaceChildren(...content);
    if (!$("sheet").open) $("sheet").showModal();
  }
  function ask(title,text,accept,action,destructive=false) {
    const actions=elt("div",undefined,"dialog-actions");
    actions.append(button("取消","secondary",closeSheet),button(accept,destructive ? "secondary danger" : "primary",action));
    sheet(title,elt("p",text,"sheet-note"),actions);
  }
  function askDelete(id) {
    const t=active(),i=t.entries.findIndex(item=>item.id===id),e=t.entries[i];
    if (!e) return;
    const stamp=JSON.stringify(e);
    ask("删除这笔木料？","第 " + t.number + " 车，第 " + (i+1) + " 笔。" + details(e) + "，共 " + e.quantity + " 根。","删除这一笔",() => {
      commit(t.id,(_,latest) => {
        const idx=latest.entries.findIndex(a=>a.id===id);
        if (idx<0 || JSON.stringify(latest.entries[idx])!==stamp) throw Error("这一笔已变动，请重新核对。");
        record(latest,idx,latest.entries[idx],null);
      },() => {closeSheet();if (editing?.id===id) endEdit(true);status("已删除，可在明细下方撤销");});
    },true);
  }
  $("undo").addEventListener("click",() => {
    const t=active(),stamp=JSON.stringify(t.lastChange);
    commit(t.id,(_,latest) => {
      const c=latest.lastChange;
      if (!c || JSON.stringify(c)!==stamp) throw Error("最近一笔已变动，请重新核对。");
      const current=c.undone ? c.before : c.after, target=c.undone ? c.after : c.before;
      latest.entries.splice(c.index,current ? 1 : 0,...(target ? [target] : []));
      c.undone=!c.undone;
    },() => {if(editing)endEdit(true);status(active().lastChange.undone ? "已撤销" : "已重做");});
  });
  function startTrip() {
    const t=active();
    if (!t.entries.length) { closeSheet();status("本车尚无明细，可直接记入");return; }
    ask("另开一车？","第 " + t.number + " 车会保留在车次记录中，随时可以回来继续记。","开新车",() => {
      commit(t.id,latest => {
        const next=truck(Math.max(...latest.trucks.map(a=>a.number))+1);
        latest.trucks.push(next);latest.active=next.id;
      },() => {closeSheet();endEdit(true);status("已打开第 " + active().number + " 车");window.scrollTo(0,0);});
    });
  }
  function tripList() {
    const ul=elt("ul",undefined,"trip-list");
    for (const t of [...data.trucks].reverse()) {
      const total=outputs(t.entries),li=elt("li"),b=button("","trip-choice",() => {
        commit(data.active,latest => { if (!latest.trucks.some(a=>a.id===t.id)) throw Error("车次已变动，请重新选择。");latest.active=t.id; },() => {closeSheet();endEdit(true);window.scrollTo(0,0);});
      });
      const top=elt("div",undefined,"trip-line");
      top.append(elt("strong","第 " + t.number + " 车"),elt("span",data.active===t.id ? "当前车次" : day(t.date),"current-tag"));
      b.append(top,elt("small",t.entries.length + " 笔 · " + total.count + " 根 · " + volumeFormat.format(total.volume) + " 方"));
      b.disabled=t.id===data.active;li.append(b);ul.append(li);
    }
    sheet("车次记录",ul,button("另开一车","secondary",startTrip));
  }
  $("cancel-edit").addEventListener("click",() => endEdit(true));
  $("new-trip").addEventListener("click",startTrip);
  $("trips").addEventListener("click",tripList);
  $("sheet-close").addEventListener("click",closeSheet);
  document.querySelectorAll("[data-kind]").forEach(b => b.addEventListener("click",() => {
    if (b.dataset.kind === kind) return;
    const next=b.dataset.kind;
    if (!draftDirty && !editing) {
      $("lengthM").value=data.defaults?.[next]?.lengthM ?? "";
      $("price").value=data.defaults?.[next]?.price ?? "";
    }
    selectKind(next);
  }));
  $("wood-form").addEventListener("input",ev => {draftDirty=true;ev.target.removeAttribute("aria-invalid");formError("");preview();});
  window.addEventListener("storage",ev => {
    if (ev.key!==storageKey && ev.key!==null) return;
    try {
      const latest=readStore();
      if (!latest) { readBlocked=true; $("storage-alert").hidden=false;$("storage-alert").textContent="本机记录已从其他窗口清除，请重新打开页面。";draw();return; }
      const changed=latest.active!==data.active;
      data=latest;if(changed){closeSheet();endEdit(true);}draw();
    } catch { status("无法读取另一窗口的更改，请重新打开页面"); }
  });
  endEdit(true);draw();
})();
