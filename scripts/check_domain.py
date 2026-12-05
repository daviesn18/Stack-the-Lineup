#!/usr/bin/env python3
"""Check stackthelineup.com after the move to Cloudflare: DNS, TLS, and the
URLs the apps depend on.

Standard library only (Python 3.9+). DNS goes through DNS-over-HTTPS, so no
dig or dnspython is needed.

    python3 scripts/check_domain.py
    python3 scripts/check_domain.py --dkim-selector resend --json > report.json

Exit code: 0 when nothing failed (warnings allowed), 1 when any check failed.

What it checks
  DNS   nameservers are Cloudflare's; apex, www and app resolve; MX, SPF and
        DMARC records exist (auth emails are sent as this domain); DKIM when
        --dkim-selector is given; CAA records, if any, allow a CA Cloudflare uses.
  TLS   apex, www and app serve a certificate that verifies, covers the host
        name, and has more than --min-days left.
  HTTP  http:// redirects to https://; the apex ends up on www (the iOS
        paywall used www because the apex had no certificate); terms and
        privacy pages load (App Review checks them); the web app and an
        SPA deep link load; apple-app-site-association is served as JSON with
        no redirect (iOS universal links refuse redirects).
"""

from __future__ import annotations

import argparse
import datetime as dt
import http.client
import json
import socket
import ssl
import sys
import urllib.parse
import urllib.request
from dataclasses import asdict, dataclass

DOMAIN = "stackthelineup.com"
APEX, WWW, APP = DOMAIN, f"www.{DOMAIN}", f"app.{DOMAIN}"

DOH_ENDPOINTS = (
    "https://cloudflare-dns.com/dns-query",
    "https://dns.google/resolve",
)
TIMEOUT = 10
USER_AGENT = "domain-check/1.0"

PASS, WARN, FAIL = "PASS", "WARN", "FAIL"


@dataclass
class Result:
    group: str
    name: str
    status: str
    detail: str


results: list[Result] = []


def record(group: str, name: str, status: str, detail: str) -> None:
    results.append(Result(group, name, status, detail))


# --------------------------------------------------------------------- DNS

def doh(name: str, rtype: str) -> list[str]:
    """Answers for name/rtype from the first DoH endpoint that responds.

    Returns only records of the asked type (a CNAME chain's intermediate
    records are dropped). Raises RuntimeError when every endpoint fails.
    """
    errors = []
    for base in DOH_ENDPOINTS:
        url = f"{base}?{urllib.parse.urlencode({'name': name, 'type': rtype})}"
        req = urllib.request.Request(
            url, headers={"accept": "application/dns-json", "user-agent": USER_AGENT}
        )
        try:
            with urllib.request.urlopen(req, timeout=TIMEOUT) as resp:
                data = json.load(resp)
        except Exception as exc:  # noqa: BLE001 - try the next resolver
            errors.append(f"{base}: {exc}")
            continue
        if data.get("Status") not in (0, 3):  # 0 NOERROR, 3 NXDOMAIN
            errors.append(f"{base}: DNS status {data.get('Status')}")
            continue
        type_num = {"A": 1, "NS": 2, "CNAME": 5, "MX": 15, "TXT": 16,
                    "AAAA": 28, "CAA": 257}[rtype]
        return [a["data"].strip('"') if rtype == "TXT" else a["data"].rstrip(".")
                for a in data.get("Answer", []) if a.get("type") == type_num]
    raise RuntimeError("; ".join(errors))


def check_dns(dkim_selector: str | None) -> None:
    g = "DNS"
    try:
        ns = doh(APEX, "NS")
    except RuntimeError as exc:
        record(g, "DNS-over-HTTPS reachable", FAIL, str(exc))
        return

    if ns and all(n.lower().endswith(".ns.cloudflare.com") for n in ns):
        record(g, "Nameservers", PASS, ", ".join(sorted(ns)))
    elif ns:
        record(g, "Nameservers", FAIL, "not all Cloudflare: " + ", ".join(sorted(ns)))
    else:
        record(g, "Nameservers", FAIL, "no NS records")

    for host in (APEX, WWW, APP):
        a, aaaa, cname = doh(host, "A"), doh(host, "AAAA"), doh(host, "CNAME")
        if a or aaaa:
            parts = []
            if cname:
                parts.append(f"CNAME {cname[0]}")
            parts.append("A " + ", ".join(a) if a else "no A")
            if aaaa:
                parts.append(f"{len(aaaa)} AAAA")
            record(g, f"{host} resolves", PASS, "; ".join(parts))
        else:
            record(g, f"{host} resolves", FAIL, "no A/AAAA records")

    mx = doh(APEX, "MX")
    record(g, "MX", PASS if mx else WARN,
           ", ".join(mx) if mx else "none: mail to @stackthelineup.com will bounce")

    txt = doh(APEX, "TXT")
    # Long TXT records arrive as several quoted strings: join them.
    spf = [t.replace('" "', "") for t in txt if t.lower().startswith("v=spf1")]
    if len(spf) == 1:
        record(g, "SPF", PASS, spf[0])
    elif len(spf) > 1:
        record(g, "SPF", FAIL, f"{len(spf)} SPF records (only one allowed)")
    else:
        record(g, "SPF", FAIL, "missing: auth emails are likely to land in spam")

    dmarc = [t for t in doh(f"_dmarc.{APEX}", "TXT") if t.lower().startswith("v=dmarc1")]
    record(g, "DMARC", PASS if dmarc else WARN, dmarc[0] if dmarc else "missing")

    if dkim_selector:
        host = f"{dkim_selector}._domainkey.{APEX}"
        dkim = doh(host, "TXT") or doh(host, "CNAME")
        record(g, f"DKIM ({dkim_selector})", PASS if dkim else FAIL,
               (dkim[0][:80] + "...") if dkim else f"nothing at {host}")
    else:
        record(g, "DKIM", WARN, "skipped: pass --dkim-selector (from your email provider)")

    caa = doh(APEX, "CAA")
    if not caa:
        record(g, "CAA", PASS, "none (any CA may issue)")
    else:
        # Cloudflare's edge certificates come from these CAs.
        ok = {"letsencrypt.org", "pki.goog", "digicert.com", "sectigo.com", "ssl.com"}
        issuers = {c.split('"')[1] for c in caa if "issue" in c and '"' in c}
        status = PASS if issuers & ok else FAIL
        record(g, "CAA", status, "; ".join(caa))


# --------------------------------------------------------------------- TLS

def check_tls(host: str, min_days: int) -> None:
    g = "TLS"
    ctx = ssl.create_default_context()
    try:
        with socket.create_connection((host, 443), timeout=TIMEOUT) as sock:
            with ctx.wrap_socket(sock, server_hostname=host) as tls:
                cert = tls.getpeercert()
                version = tls.version()
    except ssl.SSLCertVerificationError as exc:
        record(g, host, FAIL, f"certificate does not verify: {exc.verify_message}")
        return
    except (OSError, ssl.SSLError) as exc:
        record(g, host, FAIL, f"cannot connect on 443: {exc}")
        return

    expires = dt.datetime.fromtimestamp(
        ssl.cert_time_to_seconds(cert["notAfter"]), tz=dt.timezone.utc)
    days = (expires - dt.datetime.now(dt.timezone.utc)).days
    issuer = dict(x[0] for x in cert.get("issuer", ())).get("organizationName", "?")
    sans = [v for k, v in cert.get("subjectAltName", ()) if k == "DNS"]
    detail = f"{version}, issuer {issuer}, expires {expires:%Y-%m-%d} ({days} days), SAN {', '.join(sans)}"
    record(g, host, PASS if days >= min_days else WARN, detail)


# -------------------------------------------------------------------- HTTP

def fetch(url: str) -> tuple[int, dict[str, str], bytes]:
    """One request, no redirect following. Headers are lower-cased."""
    u = urllib.parse.urlsplit(url)
    conn_cls = http.client.HTTPSConnection if u.scheme == "https" else http.client.HTTPConnection
    conn = conn_cls(u.hostname, u.port, timeout=TIMEOUT)
    try:
        conn.request("GET", u.path or "/", headers={"user-agent": USER_AGENT})
        resp = conn.getresponse()
        body = resp.read(512 * 1024)
        return resp.status, {k.lower(): v for k, v in resp.getheaders()}, body
    finally:
        conn.close()


def follow(url: str, limit: int = 6) -> tuple[list[str], int, dict[str, str], bytes]:
    """Follow redirects by hand; returns (chain of URLs, final status, headers, body)."""
    chain = [url]
    for _ in range(limit):
        status, headers, body = fetch(chain[-1])
        if status in (301, 302, 303, 307, 308) and "location" in headers:
            chain.append(urllib.parse.urljoin(chain[-1], headers["location"]))
            continue
        return chain, status, headers, body
    raise RuntimeError("too many redirects: " + " -> ".join(chain))


def check_http() -> None:
    g = "HTTP"

    def run(name: str, fn) -> None:
        try:
            fn()
        except Exception as exc:  # noqa: BLE001 - report and keep going
            record(g, name, FAIL, f"{type(exc).__name__}: {exc}")

    for host in (APEX, WWW, APP):
        def http_to_https(host=host):
            chain, status, _, _ = follow(f"http://{host}/")
            ok = len(chain) > 1 and chain[1].startswith("https://")
            record(g, f"http://{host} -> https", PASS if ok else FAIL,
                   " -> ".join(chain) + f" [{status}]")
        run(f"http://{host} -> https", http_to_https)

    def apex_to_www():
        chain, status, _, _ = follow(f"https://{APEX}/")
        final = urllib.parse.urlsplit(chain[-1]).hostname
        if status == 200 and final == WWW:
            record(g, "Apex redirects to www", PASS, " -> ".join(chain))
        elif status == 200:
            record(g, "Apex redirects to www", WARN,
                   f"apex serves its own page ({final}); add a redirect rule to www")
        else:
            record(g, "Apex redirects to www", FAIL, " -> ".join(chain) + f" [{status}]")
    run("Apex redirects to www", apex_to_www)

    for path in ("/terms.html", "/privacy.html"):
        def page(path=path):
            chain, status, headers, _ = follow(f"https://{WWW}{path}")
            ctype = headers.get("content-type", "")
            ok = status == 200 and "text/html" in ctype
            record(g, f"www{path}", PASS if ok else FAIL,
                   " -> ".join(chain) + f" [{status}, {ctype or 'no content-type'}]")
        run(f"www{path}", page)

    for path, label in (("/", "Web app"), ("/join/domain-check", "SPA deep link")):
        def app_page(path=path, label=label):
            chain, status, _, body = follow(f"https://{APP}{path}")
            ok = status == 200 and b"<html" in body.lower()
            record(g, f"{label} ({APP}{path})", PASS if ok else FAIL,
                   " -> ".join(chain) + f" [{status}]")
        run(f"{label} ({APP}{path})", app_page)

    def aasa():
        url = f"https://{APP}/.well-known/apple-app-site-association"
        status, headers, body = fetch(url)  # iOS does not follow redirects here
        ctype = headers.get("content-type", "")
        if status in (301, 302, 303, 307, 308):
            record(g, "apple-app-site-association", FAIL,
                   f"redirects to {headers.get('location')}; iOS will not follow it")
            return
        if status != 200:
            record(g, "apple-app-site-association", FAIL, f"HTTP {status}")
            return
        try:
            doc = json.loads(body)
        except ValueError:
            record(g, "apple-app-site-association", FAIL,
                   "not JSON (SPA fallback serving index.html?)")
            return
        app_ids = [i for d in doc.get("applinks", {}).get("details", [])
                   for i in d.get("appIDs", [d.get("appID")]) if i]
        problems = []
        if "application/json" not in ctype:
            problems.append(f"content-type is {ctype or 'missing'}")
        if not app_ids:
            problems.append("no applinks appIDs")
        record(g, "apple-app-site-association", WARN if problems else PASS,
               "; ".join(problems) if problems else f"appIDs {', '.join(app_ids)}")
    run("apple-app-site-association", aasa)


# -------------------------------------------------------------------- main

def main() -> int:
    p = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    p.add_argument("--dkim-selector",
                   help="DKIM selector from your email provider (e.g. resend, s1)")
    p.add_argument("--min-days", type=int, default=14,
                   help="warn when a certificate expires within this many days (default 14)")
    p.add_argument("--json", action="store_true", help="print results as JSON")
    p.add_argument("--skip", action="append", choices=("dns", "tls", "http"), default=[],
                   help="skip a group of checks (repeatable)")
    args = p.parse_args()

    if "dns" not in args.skip:
        check_dns(args.dkim_selector)
    if "tls" not in args.skip:
        for host in (APEX, WWW, APP):
            check_tls(host, args.min_days)
    if "http" not in args.skip:
        check_http()

    counts = {s: sum(r.status == s for r in results) for s in (PASS, WARN, FAIL)}
    if args.json:
        json.dump({"domain": DOMAIN, "summary": counts,
                   "results": [asdict(r) for r in results]}, sys.stdout, indent=2)
        print()
    else:
        colour = sys.stdout.isatty()
        paint = {PASS: "\033[32m", WARN: "\033[33m", FAIL: "\033[31m"}
        group = None
        for r in results:
            if r.group != group:
                group = r.group
                print(f"\n{group}")
            tag = f"{paint[r.status]}{r.status}\033[0m" if colour else r.status
            print(f"  {tag}  {r.name}: {r.detail}")
        print(f"\n{counts[PASS]} passed, {counts[WARN]} warnings, {counts[FAIL]} failed")
    return 1 if counts[FAIL] else 0


if __name__ == "__main__":
    sys.exit(main())
