// Older layouts contain only visible IDs. Keep the full sequence when a
// section is hidden so restoring it doesn't move it to the end of the theme.
export function sectionSequence(layout){
  return [...new Set([...(layout?.order||[]),...(layout?.collections||[])])];
}

export function sectionPlan(layout,children){
  const ids=new Set(children.map(c=>c.id));
  const sequence=sectionSequence(layout).filter(id=>ids.has(id));
  const ranked=new Set(sequence),listed=new Set(layout?.collections);
  const order=[...new Set([...sequence,...ids])];
  const hidden=new Set(children.filter(c=>!listed.has(c.id)&&(ranked.has(c.id)||c.live)).map(c=>c.id));
  return {order,hidden:order.filter(id=>hidden.has(id))};
}

// Match every sibling by ID. Only replace this theme's slots, even if the
// old global list interleaves several themes or another theme has a draft.
export function arrangeSections(layout,plan,children){
  const members=new Set(children.map(c=>c.id));
  const valid=ids=>Array.isArray(ids)&&ids.length===new Set(ids).size&&ids.every(id=>members.has(id));
  if(!valid(plan?.order)||plan.order.length!==members.size||!valid(plan.hidden)){
    throw Object.assign(Error('子版块列表已变化，请刷新后重新调整。'),{status:409});
  }
  const previous=sectionSequence(layout);
  const available=new Set(previous);
  const slots=previous.concat(children.map(c=>c.id).filter(id=>!available.has(id)));
  let cursor=0;
  const order=slots.map(id=>members.has(id)?plan.order[cursor++]:id);
  const listed=new Set(layout.collections),hidden=new Set(plan.hidden);
  const collections=order.filter(id=>members.has(id)?!hidden.has(id):listed.has(id));
  // Automatic carousel covers used the old global order before per-theme sorting.
  const coverOrder=[...new Set([...(layout.coverOrder||[]),...slots])];
  return {collections,order,coverOrder};
}

export function includeSection(layout,id){
  if(sectionSequence(layout).includes(id))return layout;
  if(!layout.order)return {collections:[...layout.collections,id]};
  return {collections:[...layout.collections,id],order:[...layout.order,id],coverOrder:[...layout.coverOrder,id]};
}
