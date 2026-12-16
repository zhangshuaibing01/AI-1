(() => {
  const pages = [
    ["运营工作台","/#/overview","overview"],
    ["产品运营中心","/products"],
    ["运营节奏与计划","/calendar"],
    ["市场与竞品","/products?view=competitors"],
    ["关键词与广告","/products?view=ads"],
    ["价格与利润","/products?view=profit"],
    ["库存与货件","/products?view=inventory"],
    ["运营记录","/products?view=logs"],
    ["任务与巡检","/intel#tasks"],
    ["运营知识库","/intel#knowledge"],
    ["AI 智能中心","/intel#assistant"],
    ["软件对接中心","/#/integrations","integrations"]
  ];
  const menu=document.getElementById("nav");
  const nav=menu || document.createElement("nav");
  if (!menu) {
    nav.className="workspace-nav";
    const bar=document.createElement("div");
    bar.className="workspace-brand";
    bar.textContent="AI-1　运营中心";
    nav.append(bar);
    document.body.prepend(nav);
    document.body.classList.add("workspace");
  }
  nav.setAttribute("aria-label","业务导航");
  const id=new URLSearchParams(location.search).get("id");
  const product=location.pathname.startsWith("/product") && !location.pathname.startsWith("/products") && id;
  const links=pages.map(([name,url,route],i)=>{
    const a=document.createElement("a");
    const view=new URL(url,location.origin).searchParams.get("view");
    a.href=product && view ? "/product?id="+encodeURIComponent(id)+"&view="+view : url;
    if (route) a.dataset.route=route;
    a.dataset.page=String(i+1);
    const index=document.createElement("span");
    index.textContent=String(i+1).padStart(2,"0");
    a.append(index,name);
    return a;
  });
  nav.prepend(...links);
  if (!menu) {
    nav.prepend(nav.lastElementChild);
    const accounts=document.createElement("a");
    accounts.href="/ai";
    accounts.textContent="AI 账号与权限";
    nav.append(accounts);
    const mark=()=>{
      const u=new URL(location.href);
      const path=u.pathname.replace(/\.html$/,"");
      let page=path==="/calendar"?3:path==="/ai"?11:path==="/intel"?
        ({"#assistant":11,"#knowledge":10}[u.hash]||9):
        ({competitors:4,ads:5,profit:6,inventory:7,logs:8,calendar:3}[u.searchParams.get("view")]||2);
      links.forEach(a=>a.classList.toggle("active",Number(a.dataset.page)===page));
      if (matchMedia("(max-width: 900px)").matches) {
        const a=links[page-1];
        if (a) nav.scrollLeft=a.offsetLeft-16;
      }
    };
    mark();
    window.addEventListener("hashchange",mark);
    window.addEventListener("workspacechange",mark);
  }
})();
