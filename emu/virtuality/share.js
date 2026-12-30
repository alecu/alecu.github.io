// Invite links: this page without options. Multiplayer is emphasized by default;
// ?mode=solo emphasizes Solo, and older ?mode=multiplayer links still work.
// Local options (?slot=, ?debug) stay with the person who shares.
export function inviteURL(href){const url=new URL(href);url.search='';url.hash='';return url.href;}
export function playMode(search=''){return new URLSearchParams(search).get('mode')==='solo'?'solo':'multiplayer';}
