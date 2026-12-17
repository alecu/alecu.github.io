// _includes/email.html writes the address as "name (at) host (dot) net". Show it properly and make it a link.
document.querySelectorAll('.email').forEach(function (link) {
    var address = link.textContent.trim().replace(' (at) ', '@').replace(/ \(dot\) /g, '.');
    link.href = 'mailto:' + address;
    link.textContent = address;
});
