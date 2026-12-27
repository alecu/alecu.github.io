// Invite links: this page, opening in multiplayer mode. Other options
// (?slot=, ?debug) stay with the person who shares.
export function inviteURL(href){const url=new URL(href);url.search='?mode=multiplayer';url.hash='';return url.href;}
export function wantsMultiplayer(search=''){return new URLSearchParams(search).get('mode')==='multiplayer';}
