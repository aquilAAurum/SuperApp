# The Aerie feed validator (SA-2026-014 R0). Run on the mini PC (Windows PowerShell 5.1 or PowerShell 7):
#   powershell -ExecutionPolicy Bypass -File tools\validate-aerie-feeds.ps1
#   powershell -ExecutionPolicy Bypass -File tools\validate-aerie-feeds.ps1 -Only town-news,mdn -SaveDir C:\superapp\aerie-samples -Clip
# Reads tools\aerie-feeds.json (the same list as tools/validate-aerie-feeds.mjs) and writes a Markdown
# table to -Out (default .\aerie-feeds-report.md) and to the console; -Clip also copies it to the
# clipboard so it can be pasted into chat. -SaveDir keeps each response body as a test fixture.
#
# For each feed: HTTP status, redirect hops and the final host, content type, size, format (RSS 2.0 / RSS 1.0 /
# Atom / HTML / other), item count, newest item date, share of items with a link, a date and a
# description, enclosures or images, namespaced extension elements, Google News redirect links and
# <source> tags, and whether the server answers a conditional GET (ETag / Last-Modified -> 304).
# XML with a DOCTYPE or ENTITY is reported and not parsed (the ingestion refuses DTDs).
# Redirects (Q-8, T-55): followed by hand, at most 5 hops. Every hop must use https on port 443 and a
# public host name (the digest's rules in server/pb_hooks/lib/digest-core.js), and every address the
# name resolves to must be outside loopback, private (RFC 1918), tailnet (100.64.0.0/10,
# fd7a:115c:a1e0::/48), link-local, cloud metadata and IPv6 unique-local ranges. A refused hop is
# never requested and fails the feed.
# Requests carry a generic User-Agent and no cookies; nothing identifies the owner.
param(
  [string]$List = (Join-Path $PSScriptRoot 'aerie-feeds.json'),
  [string]$Out = 'aerie-feeds-report.md',
  [string[]]$Only = @(),
  [string]$SaveDir = '',
  [int]$TimeoutSeconds = 20,
  [switch]$Clip
)
$ErrorActionPreference = 'Stop'
Set-StrictMode -Version 2

$UA = 'Supra-aerie-check/1.0 (self-hosted)'
$Accept = 'application/rss+xml, application/atom+xml, application/xml;q=0.9, text/xml;q=0.9, text/html;q=0.5, */*;q=0.1'
$MaxBytes = 2 * 1024 * 1024
$MaxHops = 5
$PrivateSuffix = '(^|\.)(localhost|localdomain|local|internal|intranet|corp|lan|home|arpa|ts\.net)$'
$RebindSuffix = '(^|\.)(nip\.io|sslip\.io|xip\.io|traefik\.me|localtest\.me|lvh\.me|vcap\.me|local\.gd|lacolhost\.com)$'
$KnownPrefixes = @('dc', 'content', 'media', 'atom', 'itunes', 'slash', 'wfw', 'sy', 'yt', 'georss')
$CoreTags = @('title', 'link', 'description', 'pubdate', 'guid', 'category', 'author', 'comments', 'enclosure', 'source', 'id', 'updated', 'published', 'summary', 'content', 'contributor', 'rights')
$RxOpt = [Text.RegularExpressions.RegexOptions]'IgnoreCase, Singleline'

# TLS 1.2 (and 1.3 where .NET has it) for Windows PowerShell 5.1.
try { [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12 } catch { }
try { [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]'Tls13' } catch { }

function Get-Tag([string]$Block, [string]$Name) {
  $m = [regex]::Match($Block, "<$Name(?:\s[^>]*)?>(.*?)</$Name>", $RxOpt)
  if (-not $m.Success) { return '' }
  return ([regex]::Replace($m.Groups[1].Value, '<!\[CDATA\[(.*?)\]\]>', '$1', $RxOpt)).Trim()
}

function ConvertTo-FeedDate([string]$Text) {
  $t = ($Text -replace '\s+', ' ').Trim()
  if (-not $t) { return $null }
  $t = $t -replace '^[A-Za-z]{3},\s*', ''
  $zones = @{ 'EST' = '-05:00'; 'EDT' = '-04:00'; 'CST' = '-06:00'; 'CDT' = '-05:00'; 'MST' = '-07:00'; 'MDT' = '-06:00'; 'PST' = '-08:00'; 'PDT' = '-07:00'; 'GMT' = '+00:00'; 'UTC' = '+00:00'; 'UT' = '+00:00'; 'Z' = '+00:00' }
  foreach ($z in $zones.Keys) { if ($t -match " $z$") { $t = $t -replace " $z$", " $($zones[$z])" } }
  $t = $t -replace ' ([+-]\d{2})(\d{2})$', ' $1:$2'
  $d = [DateTimeOffset]::MinValue
  if ([DateTimeOffset]::TryParse($t, [Globalization.CultureInfo]::InvariantCulture, [Globalization.DateTimeStyles]::AssumeUniversal, [ref]$d)) { return $d.UtcDateTime }
  return $null
}

function Resolve-Href([string]$Href, [string]$Base) {
  try { return (New-Object Uri((New-Object Uri($Base)), ($Href -replace '&amp;', '&'))).AbsoluteUri } catch { return '' }
}

function Find-FeedLinks([string]$Html, [string]$PageUrl) {
  $out = New-Object System.Collections.Generic.List[string]
  foreach ($m in [regex]::Matches($Html, '<link\b[^>]*>', $RxOpt)) {
    $t = $m.Value
    if ($t -notmatch 'rel=["'']?alternate' -or $t -notmatch 'type=["'']application/(rss|atom)\+xml["'']') { continue }
    $h = [regex]::Match($t, 'href=["'']([^"'']+)["'']', $RxOpt)
    if ($h.Success) { $u = Resolve-Href $h.Groups[1].Value $PageUrl; if ($u -and -not $out.Contains($u)) { $out.Add($u) } }
  }
  foreach ($m in [regex]::Matches($Html, 'href=["'']([^"'']*RSSFeed\.aspx[^"'']*)["'']', $RxOpt)) {
    $u = Resolve-Href $m.Groups[1].Value $PageUrl
    if ($u -and -not $out.Contains($u)) { $out.Add($u) }
  }
  return @($out | Select-Object -First 25)
}

function Get-YouTubeChannelId([string]$Html) {
  $m = [regex]::Match($Html, '"(?:channelId|externalId)"\s*:\s*"(UC[0-9A-Za-z_-]{22})"')
  if (-not $m.Success) { $m = [regex]::Match($Html, 'channel/(UC[0-9A-Za-z_-]{22})') }
  if ($m.Success) { return $m.Groups[1].Value }
  return $null
}

function New-Info {
  return [ordered]@{ format = 'other'; dtd = $false; items = 0; newest = $null; withLink = 0; withDate = 0; unparsedDates = 0; withDesc = 0; media = 0; googleNewsLinks = 0; sourceTags = 0; extensions = @(); feedLinks = @(); title = '' }
}

function Get-FeedInfo([string]$Body, [string]$ContentType) {
  $r = New-Info
  $s = $Body -replace "^\uFEFF", ''
  $head = if ($s.Length -gt 4096) { $s.Substring(0, 4096) } else { $s }
  $looksXml = ($s -match '^\s*<\?xml') -or ($head -match '<(rss|feed|rdf:RDF)[\s>]')
  if (-not $looksXml -and (($head -match '<!DOCTYPE\s+html') -or ($head -match '<html[\s>]') -or ($ContentType -match 'text/html'))) { $r.format = 'HTML'; return $r }
  if (($head -match '<!DOCTYPE') -or ($s -match '<!ENTITY')) { $r.dtd = $true; $r.format = 'XML with DTD (refused)'; return $r }
  $itemRx = $null
  if ($head -match '<rss[\s>]') {
    $v = [regex]::Match($head, '<rss[^>]*\bversion=["'']([^"'']+)["'']', $RxOpt)
    $r.format = if ($v.Success) { "RSS $($v.Groups[1].Value)" } else { 'RSS (no version)' }
    $itemRx = '<item[\s>].*?</item>'
  } elseif ($head -match '<rdf:RDF[\s>]') {
    $r.format = 'RSS 1.0 (RDF)'; $itemRx = '<item[\s>].*?</item>'
  } elseif ($head -match '<feed[\s>]') {
    $r.format = if ($head -match 'xmlns=["'']http://www\.w3\.org/2005/Atom["'']') { 'Atom' } else { 'Atom (no namespace)' }
    $itemRx = '<entry[\s>].*?</entry>'
  } else {
    $r.format = if ($looksXml) { 'XML, not a feed' } else { 'not a feed' }
    return $r
  }
  $atom = $r.format.StartsWith('Atom')
  $split = if ($atom) { '<entry[\s>]' } else { '<item[\s>]' }
  $channelHead = [regex]::Split($s, $split, $RxOpt)[0]
  $title = (Get-Tag $channelHead 'title') -replace '\s+', ' '
  $r.title = if ($title.Length -gt 80) { $title.Substring(0, 80) } else { $title }
  $ext = New-Object System.Collections.Generic.List[string]
  $newest = $null
  foreach ($m in [regex]::Matches($s, $itemRx, $RxOpt)) {
    $b = $m.Value
    $r.items++
    $link = ''
    if ($atom) {
      $lm = [regex]::Match($b, '<link\b[^>]*rel=["'']alternate["''][^>]*>', $RxOpt)
      if (-not $lm.Success) { $lm = [regex]::Match($b, '<link\b[^>]*>', $RxOpt) }
      if ($lm.Success) { $hm = [regex]::Match($lm.Value, 'href=["'']([^"'']+)["'']', $RxOpt); if ($hm.Success) { $link = $hm.Groups[1].Value } }
    } else {
      $link = Get-Tag $b 'link'
      if (-not $link -and $b -match '<guid[^>]*isPermaLink=["'']true["'']') { $link = Get-Tag $b 'guid' }
    }
    if ($link -match '^https?://') { $r.withLink++ }
    if (Test-GoogleNewsLink $link) { $r.googleNewsLinks++ }
    if ($b -match '<source\b[^>]*url=') { $r.sourceTags++ }
    $when = if ($atom) { Get-Tag $b 'published' } else { Get-Tag $b 'pubDate' }
    if (-not $when) { $when = if ($atom) { Get-Tag $b 'updated' } else { Get-Tag $b 'dc:date' } }
    if ($when) {
      $at = ConvertTo-FeedDate $when
      if ($null -eq $at) { $r.unparsedDates++ } else { $r.withDate++; if ($null -eq $newest -or $at -gt $newest) { $newest = $at } }
    }
    if ((Get-Tag $b 'description') -or (Get-Tag $b 'content:encoded') -or (Get-Tag $b 'summary') -or (Get-Tag $b 'content') -or (Get-Tag $b 'media:description')) { $r.withDesc++ }
    if ($b -match '<enclosure\b|<media:(content|thumbnail)\b|<itunes:image\b|<img\b|&lt;img\b') { $r.media++ }
    foreach ($t in [regex]::Matches($b, '<([A-Za-z][\w.-]*):([A-Za-z][\w.-]*)[\s>/]')) {
      $name = "$($t.Groups[1].Value):$($t.Groups[2].Value)"
      if (($KnownPrefixes -notcontains $t.Groups[1].Value.ToLower()) -and ($CoreTags -notcontains $t.Groups[2].Value.ToLower()) -and -not $ext.Contains($name)) { $ext.Add($name) }
    }
  }
  if ($null -ne $newest) { $r.newest = $newest.ToString('yyyy-MM-dd HH:mm') }
  $r.extensions = @($ext | Select-Object -First 8)
  return $r
}

function Get-Verdict([string]$Kind, $Row) {
  if ($Row.error) { return @('FAIL', $Row.error) }
  if ($Row.refused) { return @('FAIL', $Row.refused) }
  if ($Row.status -lt 200 -or $Row.status -ge 300) { return @('FAIL', "HTTP $($Row.status)") }
  if ($Row.overCap) { return @('FAIL', "over $($MaxBytes / 1048576) MB") }
  $i = $Row.info
  if ($Kind -eq 'page') { if ($i.feedLinks.Count) { return @('PASS', "$($i.feedLinks.Count) feed link(s) advertised") } else { return @('CHECK', 'page answers; no feed advertised') } }
  if ($i.dtd) { return @('FAIL', 'DOCTYPE/ENTITY in XML') }
  if ($i.format -notmatch '^(RSS|Atom)') { return @('FAIL', $i.format) }
  if (-not $i.items) { return @('CHECK', 'feed parses, 0 items') }
  if ($i.withLink -lt $i.items) { return @('CHECK', "$($i.items - $i.withLink) item(s) without a link") }
  if ($i.withDate -lt $i.items) { return @('CHECK', "$($i.items - $i.withDate) item(s) without a usable date") }
  return @('PASS', '')
}

function Get-Charset([string]$ContentType, [byte[]]$Bytes) {
  $m = [regex]::Match($ContentType, 'charset=["'']?([\w.-]+)', $RxOpt)
  if ($m.Success) { return $m.Groups[1].Value }
  $n = [Math]::Min(200, $Bytes.Length)
  $headText = [Text.Encoding]::ASCII.GetString($Bytes, 0, $n)
  $m = [regex]::Match($headText, 'encoding=["'']([\w.-]+)["'']', $RxOpt)
  if ($m.Success) { return $m.Groups[1].Value }
  return 'utf-8'
}

# Why an address must never be fetched, or '' for a public one (mirrors deniedAddress in digest-core.js).
function Get-DeniedReason([Net.IPAddress]$Ip) {
  if ($Ip.AddressFamily -eq [Net.Sockets.AddressFamily]::InterNetworkV6) {
    $b = $Ip.GetAddressBytes()
    $mapped = $true
    for ($k = 0; $k -lt 10; $k++) { if ($b[$k] -ne 0) { $mapped = $false } }
    if ($mapped -and $b[10] -eq 255 -and $b[11] -eq 255) { return Get-DeniedReason (New-Object Net.IPAddress (, [byte[]]$b[12..15])) }
    if ([Net.IPAddress]::IPv6Loopback.Equals($Ip)) { return 'loopback' }
    if ([Net.IPAddress]::IPv6Any.Equals($Ip)) { return 'unspecified' }
    if ($b[0] -eq 0xfd -and $b[1] -eq 0x7a -and $b[2] -eq 0x11 -and $b[3] -eq 0x5c -and $b[4] -eq 0xa1 -and $b[5] -eq 0xe0) { return 'tailnet (fd7a:115c:a1e0::/48)' }
    if (($b[0] -band 0xfe) -eq 0xfc) { return 'unique local (fc00::/7)' }
    if ($b[0] -eq 0xfe -and (($b[1] -band 0xc0) -eq 0x80 -or ($b[1] -band 0xc0) -eq 0xc0)) { return 'link-local' }
    if ($b[0] -eq 0xff) { return 'multicast' }
    if ($b[0] -eq 0x20 -and $b[1] -eq 0x02) { return Get-DeniedReason (New-Object Net.IPAddress (, [byte[]]$b[2..5])) }
    if ($b[0] -eq 0x00 -and $b[1] -eq 0x64 -and $b[2] -eq 0xff -and $b[3] -eq 0x9b) { return Get-DeniedReason (New-Object Net.IPAddress (, [byte[]]$b[12..15])) }
    return ''
  }
  $o = $Ip.GetAddressBytes()
  if ($o[0] -eq 0) { return 'this network' }
  if ($o[0] -eq 127) { return 'loopback' }
  if ($o[0] -eq 10 -or ($o[0] -eq 172 -and $o[1] -ge 16 -and $o[1] -le 31) -or ($o[0] -eq 192 -and $o[1] -eq 168)) { return 'private network' }
  if ($o[0] -eq 100 -and $o[1] -ge 64 -and $o[1] -le 127) { return 'tailnet or carrier NAT (100.64.0.0/10)' }
  if ($o[0] -eq 169 -and $o[1] -eq 254) { if ($o[2] -eq 169 -and $o[3] -eq 254) { return 'cloud metadata' } else { return 'link-local' } }
  if ($o[0] -eq 192 -and $o[1] -eq 0 -and ($o[2] -eq 0 -or $o[2] -eq 2)) { return 'reserved' }
  if ($o[0] -eq 198 -and ($o[1] -eq 18 -or $o[1] -eq 19)) { return 'reserved' }
  if (($o[0] -eq 198 -and $o[1] -eq 51 -and $o[2] -eq 100) -or ($o[0] -eq 203 -and $o[1] -eq 0 -and $o[2] -eq 113)) { return 'reserved' }
  if ($o[0] -ge 224) { return 'multicast or reserved' }
  return ''
}

# Is the URL's parsed host exactly $Domain (or, with -Subdomains, below it on a dot boundary)? Never a
# substring match: 'evil.com/?x=domain', 'domain.evil.com', 'evildomain' and 'domain@evil.com' are false.
function Test-HostIs([string]$Url, [string]$Domain, [switch]$Subdomains) {
  $u = $null
  if (-not [Uri]::TryCreate("$Url".Trim(), [UriKind]::Absolute, [ref]$u)) { return $false }
  if (($u.Scheme -ne 'https' -and $u.Scheme -ne 'http') -or $u.UserInfo) { return $false }
  $h = $u.Host.ToLowerInvariant(); $d = $Domain.ToLowerInvariant()
  return ($h -eq $d) -or ($Subdomains -and $h.EndsWith(".$d"))
}

# A Google News redirect link (news.google.com/articles/... or /rss/articles/...), by parsed host and path.
function Test-GoogleNewsLink([string]$Link) {
  if (-not (Test-HostIs $Link 'news.google.com')) { return $false }
  return ([Uri]"$Link".Trim()).AbsolutePath -match '^/(rss/)?articles/'
}

# Why a hop must not be requested, or '' (mirrors checkUrl in digest-core.js, plus a DNS check).
function Get-HopProblem([string]$Url) {
  if ($Url -notmatch '^https://') { return 'not https' }
  if ($Url -match '^https://(?:[^/?#]*@)?\[') { return 'IP address' }
  $m = [regex]::Match($Url, '^https://([^/?#:@\s\\]+)(?::(\d+))?(?:[/?#][^\s\\]*)?$', 'IgnoreCase')
  if (-not $m.Success) { return 'malformed address' }
  $h = $m.Groups[1].Value.ToLowerInvariant()
  if ($m.Groups[2].Success -and $m.Groups[2].Value -ne '443') { return 'port other than 443' }
  if ($h -match '[^a-z0-9.-]') { return 'non-ASCII or invalid host' }
  if ($h -match '^[0-9a-fx.]+$' -and $h -match '[0-9]' -and $h -notmatch '[g-wyz]') { return 'IP address' }
  $labels = $h.Split('.')
  if ($labels.Count -lt 2 -or ($labels -contains '')) { return 'not a public host name' }
  if ($labels[-1] -notmatch '^([a-z]{2,63}|xn--[a-z0-9-]{1,59})$') { return 'not a public host name' }
  if ($h -match $PrivateSuffix) { return 'private host name' }
  if ($h -match $RebindSuffix) { return 'wildcard DNS name' }
  # The host .NET will connect to must be exactly the host checked above (no parser differential).
  $u = $null
  if (-not [Uri]::TryCreate($Url, [UriKind]::Absolute, [ref]$u)) { return 'malformed address' }
  if ($u.Scheme -ne 'https' -or $u.UserInfo -or $u.Port -ne 443 -or $u.Host.ToLowerInvariant() -ne $h) { return 'address parses differently' }
  $addrs = @()
  try { $addrs = @([Net.Dns]::GetHostAddresses($h)) } catch { return 'name does not resolve' }
  if (-not $addrs.Count) { return 'name does not resolve' }
  foreach ($a in $addrs) { $d = Get-DeniedReason $a; if ($d) { return "resolves to a $d address" } }
  return ''
}

# A redirect's Location resolved against the URL that answered; '' when it cannot be resolved safely.
function Resolve-Location([string]$Location, [string]$Base) {
  $l = "$Location".Trim()
  if (-not $l -or $l -match '[\s\\]' -or $l -match '[\x00-\x1f\x7f]') { return '' }
  try { return (New-Object Uri((New-Object Uri($Base)), $l)).AbsoluteUri } catch { return '' }
}

# One GET with redirects followed by hand (Q-8) and a byte cap. Returns status, hops, final URL,
# headers of interest and the decoded body; 'refused' names a hop the policy refused (never requested).
function Invoke-Get([string]$Url, [hashtable]$Extra = @{}) {
  $hops = New-Object System.Collections.Generic.List[object]
  $cur = $Url
  while ($true) {
    $why = Get-HopProblem $cur
    if ($why) {
      $prefix = if ($hops.Count) { 'redirect refused' } else { 'blocked url' }
      return [ordered]@{ status = 0; hops = $hops; refused = "${prefix}: $why"; contentType = ''; etag = ''; lastModified = ''; finalUrl = $cur; bytes = 0; overCap = $false; body = ''; raw = $null }
    }
    $o = Invoke-OneGet $cur $Extra
    if (@(301, 302, 303, 307, 308) -contains $o.status) {
      $next = Resolve-Location $o.location $cur
      if (-not $next) { $o.refused = 'redirect refused: missing or malformed Location'; $o.hops = $hops; return $o }
      if ($hops.Count -ge $MaxHops) { $o.refused = "redirect refused: more than $MaxHops redirects"; $o.hops = $hops; return $o }
      $hops.Add([ordered]@{ status = $o.status; host = (Get-HostOf $cur) })
      $cur = $next
      continue
    }
    $o.hops = $hops
    return $o
  }
}

# One request, no automatic redirects, with a byte cap.
function Invoke-OneGet([string]$Url, [hashtable]$Extra = @{}) {
  $o = [ordered]@{ status = 0; hops = $null; refused = ''; location = ''; contentType = ''; etag = ''; lastModified = ''; finalUrl = $Url; bytes = 0; overCap = $false; body = ''; raw = $null }
  $req = [Net.HttpWebRequest]::Create($Url)
  $req.Method = 'GET'
  $req.UserAgent = $UA
  $req.Accept = $Accept
  $req.AllowAutoRedirect = $false
  $req.Timeout = $TimeoutSeconds * 1000
  $req.ReadWriteTimeout = $TimeoutSeconds * 1000
  $req.AutomaticDecompression = [Net.DecompressionMethods]'GZip, Deflate'
  $req.CookieContainer = $null
  if ($Extra.ContainsKey('If-None-Match')) { $req.Headers.Add('If-None-Match', $Extra['If-None-Match']) }
  if ($Extra.ContainsKey('If-Modified-Since')) { try { $req.IfModifiedSince = [DateTime]::Parse($Extra['If-Modified-Since'], [Globalization.CultureInfo]::InvariantCulture) } catch { } }
  $resp = $null
  try { $resp = $req.GetResponse() }
  catch [Net.WebException] {
    if ($_.Exception.Response) { $resp = $_.Exception.Response } else { throw }
  }
  try {
    $o.status = [int]$resp.StatusCode
    $o.contentType = [string]$resp.ContentType
    $o.etag = [string]$resp.Headers['ETag']
    $o.lastModified = [string]$resp.Headers['Last-Modified']
    $o.location = [string]$resp.Headers['Location']
    $stream = $resp.GetResponseStream()
    $ms = New-Object IO.MemoryStream
    $buf = New-Object byte[] 65536
    while (($n = $stream.Read($buf, 0, $buf.Length)) -gt 0) {
      $o.bytes += $n
      if ($o.bytes -gt $MaxBytes) { $o.overCap = $true; break }
      $ms.Write($buf, 0, $n)
    }
    $stream.Close()
    $bytes = $ms.ToArray()
    $o.raw = $bytes
    $enc = [Text.Encoding]::UTF8
    try { $enc = [Text.Encoding]::GetEncoding((Get-Charset $o.contentType $bytes)) } catch { }
    $o.body = $enc.GetString($bytes)
  } finally { $resp.Close() }
  return $o
}

function Get-ShortError($Err) {
  $msg = $Err.Exception.Message
  if ($Err.Exception.InnerException) { $msg = $Err.Exception.InnerException.Message }
  $msg = ($msg -replace '\|', '/' -replace '\s+', ' ').Trim()
  if ($msg.Length -gt 80) { $msg = $msg.Substring(0, 80) }
  return $msg
}

function Get-HostOf([string]$Url) { try { return (New-Object Uri($Url)).Authority } catch { return '' } }

# Writes one response body under $Dir. The file name comes only from the catalogue id reduced to
# [a-z0-9-] and a fixed extension, never from network data; the full path must stay directly inside
# $Dir; at most $MaxBytes are written.
function Save-Sample([string]$Dir, [string]$Id, [bool]$Html, [byte[]]$Bytes) {
  $safe = (("$Id".ToLowerInvariant() -replace '[^a-z0-9-]+', '-') -replace '-+', '-').Trim('-')
  if ($safe.Length -gt 64) { $safe = $safe.Substring(0, 64) }
  if (-not $safe) { throw 'save refused: empty feed id' }
  $full = [IO.Path]::GetFullPath($Dir).TrimEnd([IO.Path]::DirectorySeparatorChar, [IO.Path]::AltDirectorySeparatorChar)
  $ext = if ($Html) { 'html' } else { 'xml' }
  $file = [IO.Path]::GetFullPath((Join-Path $full "$safe.$ext"))
  if ([IO.Path]::GetDirectoryName($file) -ne $full) { throw 'save refused: path escapes the save directory' }
  $n = [Math]::Min($Bytes.Length, $MaxBytes)
  New-Item -ItemType Directory -Force -Path $full | Out-Null
  $fs = [IO.File]::Create($file)
  try { $fs.Write($Bytes, 0, $n) } finally { $fs.Close() }
  return $file
}

function Test-Feed($Feed) {
  $row = [ordered]@{ feed = $Feed; status = 0; contentType = ''; finalHost = ''; hops = @(); refused = ''; bytes = 0; info = (New-Info); conditional = ''; validators = ''; error = ''; overCap = $false; resolved = '' }
  try {
    $url = $Feed.url
    if ($Feed.kind -eq 'youtube') {
      $page = Invoke-Get $url
      $id = $null
      if ($page.status -eq 200) { $id = Get-YouTubeChannelId $page.body }
      if (-not $id) {
        $row.status = $page.status; $row.contentType = $page.contentType; $row.hops = @($page.hops); $row.refused = $page.refused; $row.finalHost = Get-HostOf $page.finalUrl
        if ($page.status -eq 200) { $row.error = 'channel id not found on the page' }
        return $row
      }
      $url = "https://www.youtube.com/feeds/videos.xml?channel_id=$id"
      $row.resolved = $url
    }
    $r = Invoke-Get $url
    $row.status = $r.status; $row.contentType = $r.contentType; $row.bytes = $r.bytes; $row.overCap = $r.overCap; $row.finalHost = Get-HostOf $r.finalUrl; $row.hops = @($r.hops); $row.refused = $r.refused
    if ($r.refused) { return $row }
    $row.info = Get-FeedInfo $r.body $r.contentType
    if ($Feed.kind -eq 'page') { $row.info.feedLinks = @(Find-FeedLinks $r.body $r.finalUrl) }
    if ($SaveDir -and $r.raw) { Save-Sample $SaveDir $Feed.id ($row.info.format -eq 'HTML') $r.raw | Out-Null }
    $row.validators = "$(if ($r.etag) { 'ETag' } else { '-' }) / $(if ($r.lastModified) { 'LM' } else { '-' })"
    if ($r.status -eq 200 -and ($r.etag -or $r.lastModified)) {
      $h = @{}
      if ($r.etag) { $h['If-None-Match'] = $r.etag }
      if ($r.lastModified) { $h['If-Modified-Since'] = $r.lastModified }
      try { $c = Invoke-Get $url $h; $row.conditional = if ($c.status -eq 304) { '304' } else { "no ($($c.status))" } }
      catch { $row.conditional = "error ($(Get-ShortError $_))" }
    }
  } catch {
    $row.error = Get-ShortError $_
  }
  return $row
}

function Format-Cell($v) {
  if ($null -eq $v -or "$v" -eq '') { return '-' }
  return ("$v" -replace '\|', '/' -replace "`r?`n", ' ')
}

function Format-Pct([int]$n, [int]$d) { if ($d) { return "$([Math]::Round(100 * $n / $d))%" } else { return '-' } }

# ---- main ------------------------------------------------------------------------------------------
$catalogue = Get-Content -Raw -Encoding UTF8 -Path $List | ConvertFrom-Json
# Every entry is checked before anything is fetched: a [a-z0-9-] id, a known kind, a URL the policy allows.
$bad = @()
$ids = @{}
foreach ($f in @($catalogue.feeds)) {
  if ("$($f.id)" -cnotmatch '^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$') { $bad += "id '$($f.id)' must match [a-z0-9-]" }
  elseif ($ids.ContainsKey("$($f.id)")) { $bad += "duplicate id $($f.id)" } else { $ids["$($f.id)"] = $true }
  if (@('feed', 'page', 'youtube') -cnotcontains "$($f.kind)") { $bad += "$($f.id): unknown kind" }
  if ("$($f.url)" -notmatch '^https://') { $bad += "$($f.id): url refused (not https)" }
}
if ($bad.Count) { throw ("catalogue refused:`n  " + ($bad -join "`n  ")) }
$feeds = @($catalogue.feeds | Where-Object { $Only.Count -eq 0 -or $Only -contains $_.id })
$rows = @()
foreach ($f in $feeds) {
  Write-Host "checking $($f.id) ..."
  $rows += , (Test-Feed $f)
}

$counts = @{ PASS = 0; CHECK = 0; FAIL = 0 }
$body = @()
$n = 0
foreach ($row in $rows) {
  $n++
  $v = Get-Verdict $row.feed.kind $row
  $counts[$v[0]]++
  $i = $row.info
  $isFeed = $i.format -match '^(RSS|Atom)'
  $notes = New-Object System.Collections.Generic.List[string]
  if ($v[1]) { $notes.Add($v[1]) }
  $hops = @($row.hops)
  if ($hops.Count) { $notes.Add('via ' + (($hops | ForEach-Object { "$($_.host) ($($_.status))" }) -join ' > ')) }
  if ($row.resolved) { $notes.Add("feed $($row.resolved -replace '^https://www\.youtube\.com/feeds/videos\.xml\?channel_id=', 'channel_id=')") }
  if ($i.googleNewsLinks) { $notes.Add("$($i.googleNewsLinks) Google News redirect link(s), $($i.sourceTags) <source> tag(s)") }
  if ($i.extensions.Count) { $notes.Add("ext: $($i.extensions -join ', ')") }
  if ($i.unparsedDates) { $notes.Add("$($i.unparsedDates) unparsed date(s)") }
  if ($row.feed.kind -eq 'page' -and $i.feedLinks.Count) { $notes.Add("feeds: $($i.feedLinks -join ' ; ')") }
  $cells = @(
    $n,
    $row.feed.id,
    $row.feed.origin,
    $v[0],
    $(if ($row.status) { $row.status } else { '-' }),
    $hops.Count,
    $(if ($row.finalHost) { $row.finalHost } else { '-' }),
    ($row.contentType -split ';')[0],
    $i.format,
    $(if ($isFeed) { $i.items } else { '-' }),
    $(if ($isFeed -and $i.newest) { $i.newest } else { '-' }),
    $(if ($isFeed) { "$(Format-Pct $i.withLink $i.items) / $(Format-Pct $i.withDate $i.items) / $(Format-Pct $i.withDesc $i.items)" } else { '-' }),
    $(if ($isFeed) { $i.media } else { '-' }),
    $(if ($row.validators) { "$($row.validators) / $(if ($row.conditional) { $row.conditional } else { '-' })" } else { '-' }),
    $(if ($row.bytes) { "$([Math]::Round($row.bytes / 1024)) KB" } else { '-' }),
    ($notes -join '; ')
  ) | ForEach-Object { Format-Cell $_ }
  $body += "| $($cells -join ' | ') |"
}

$psName = "PowerShell $($PSVersionTable.PSVersion.Major).$($PSVersionTable.PSVersion.Minor)"
$lines = @(
  "### Aerie feed check ($psName, $((Get-Date).ToUniversalTime().ToString('yyyy-MM-dd HH:mm')) UTC)",
  '',
  "PASS $($counts.PASS) / CHECK $($counts.CHECK) / FAIL $($counts.FAIL) of $($rows.Count). User-Agent `"$UA`". Links/dates/descriptions are the share of items that have each. Redirects followed by hand (at most $MaxHops), every hop checked with the digest's policy including resolved addresses.",
  '',
  '| # | Feed | Origin | Result | HTTP | Hops | Final host | Content type | Format | Items | Newest (UTC) | Link / date / desc | Media items | ETag / LM / 304 | Size | Notes |',
  '| --: | :-- | :-- | :-- | --: | --: | :-- | :-- | :-- | --: | :-- | :-- | --: | :-- | --: | :-- |'
) + $body
$md = ($lines -join "`r`n") + "`r`n"
$outPath = if ([IO.Path]::IsPathRooted($Out)) { $Out } else { Join-Path (Get-Location) $Out }
[IO.File]::WriteAllText($outPath, $md, (New-Object Text.UTF8Encoding($false)))
Write-Output $md
if ($Clip) { $md | Set-Clipboard; Write-Host 'Report copied to the clipboard.' }
Write-Host "Report written to $Out"
