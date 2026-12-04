#!/usr/bin/env python3
"""모바일 청첩장 미니앱 페이지를 GitHub Pages용 정적 청첩장으로 빌드한다.

- 미니앱 state(get df11b272-...)의 최신 값을 그대로 굽는다.
  state는 `mini-app state get` 결과에서 추출한 downloads/wedding-gh-pages-work/state.json
  (없으면 아래 FALLBACK 값 사용).
- 카카오톡/OG 미리보기 태그, 폰트, 검색 노출 방지 메타를 넣는다.
- 미니앱 전용 UI(샘플 안내 리본, 청첩장 수정 버튼)를 뺀다.
- 일반 모바일 브라우저에서 지도 앱(네이버지도·카카오맵·티맵)이 열리도록 링크를 만든다.
- 계좌는 실제 번호가 있는 것만 노출하고, 빈 계좌/계좌 없는 측은 숨긴다.
- 약도 이미지(images.map)는 map.jpg로 함께 배포한다.
"""
import base64
import json
import os
import re
import shutil
import subprocess
import sys

MINI_APP_ID = "df11b272-ca12-4724-bcee-13441f1ead4e"

SRC = "wedding-invitation/index.html"
OUT = "downloads/wedding-gh-pages/index.html"
WORK = "downloads/wedding-gh-pages-work"
STATE_JSON = os.path.join(WORK, "state.json")
WI_IMAGES_JSON = os.path.join(WORK, "wi_images.json")
MAP_SRC = os.path.join(WORK, "map.jpg")
MAP_OUT = "downloads/wedding-gh-pages/map.jpg"

SITE = "https://yourbam.github.io/wedding-invitation/"

# ── state.json 이 없을 때만 사용하는 값 ────────────────────────────
FALLBACK = {
    "wi_couple": {
        "groom": "최민준", "groomPhone": "010-8498-1004",
        "bride": "형지혜", "bridePhone": "010-7935-0409",
        "groomFather": "", "groomFatherPhone": "",
        "groomMother": "서남숙", "groomMotherPhone": "010-2959-8128",
        "brideFather": "형모환", "brideFatherPhone": "010-6528-9831",
        "brideMother": "이정숙", "brideMotherPhone": "010-9717-9831",
    },
    "wi_ceremony": {
        "date": "2027-03-27", "time": "12:30",
        "venue": "라테라스", "hall": "3층 라끄블랑홀",
        "address": "대구 달서구 구마로 152",
        "subway": "1호선 서부정류장역 1번 출구 건너, 버스환승 또는 택시 (5분 소요) 환승버스 618, 651, 518, 564, 726 2호선 죽전역 2번출구, 버스 달서5 환승하여 대구공업대학교 앞 하차 (16분 소요)",
        "bus": "대구공업대학교1 - 726, 501, 518, 564, 651 대구공업대학교2 - 651, 564, 726, 501, 518 대구공업대학교 앞 - 618, 달서5, 653, 356 더샵 달서센트럴아파트 정류장 - 356, 726, 156, 518, 달서5, 653",
        "parking": "대구공업대학교 2시간 무료주차 (예식당일 주차 후 웨딩홀에 비치 된 등록기기에 차량번호를 등록하시면 2시간 무료주차 가능 미등록시 차주 본인 주차비부담)",
    },
    "wi_greeting": {
        "headline": "우리의 봄날에, 함께해 주세요",
        "message": "서로 다른 계절을 지나\n같은 봄을 마주하게 되었습니다.\n\n저희 두 사람, 이제 한 걸음씩\n같은 방향으로 걸어가려 합니다.\n\n부디 오셔서 저희의 첫걸음을\n따뜻하게 지켜봐 주세요.",
    },
    "wi_accounts": {
        "groom": [{"bank": "신한은행", "number": "", "holder": "최민준"}],
        "bride": [{"bank": "국민은행", "number": "96389040950", "holder": "형지혜"}],
    },
    "wi_theme": "ivory",
    "wi_rsvp": "",
    "images": {"hero": "hero.jpg", "gallery": ["gallery1.jpg", "gallery2.jpg", "gallery3.jpg"]},
}


def read_saved_value(v):
    """state get 결과의 값 → 실제 저장된 텍스트 (큰 값은 파일로 떨어진다)."""
    if isinstance(v, dict) and v.get("omitted"):
        path = v.get("saved_to", "")
        if not path or not os.path.exists(path):
            return None
        raw = open(path, encoding="utf-8").read()
        i = raw.find("{")
        return raw[i:] if i >= 0 else raw
    return v


def state_values():
    """키별로 따로 읽는다 (전체 조회는 too_large로 실패할 수 있음)."""
    keys = ["wi_couple", "wi_ceremony", "wi_greeting", "wi_accounts",
            "wi_theme", "wi_notices", "wi_rsvp", "wi_images"]
    vals = {}
    for k in keys:
        p = subprocess.run(
            ["mini-app", "state", "get", MINI_APP_ID, k],
            capture_output=True, text=True
        )
        if p.returncode != 0:
            print("· state get", k, "실패:", p.stderr.strip()[:120], file=sys.stderr)
            continue
        try:
            res = json.loads(p.stdout)
        except Exception as e:
            print("· state get", k, "파싱 실패:", e, file=sys.stderr)
            continue
        values = res.get("data", {}).get("values", {})
        if k in values:
            vals[k] = values[k]
    return vals


def read_gallery_keys():
    """미니앱이 사진을 1장씩 나눠 저장한 wi_gal_count / wi_gal_0..N 을 읽는다."""
    def get_one(k):
        p = subprocess.run(
            ["mini-app", "state", "get", MINI_APP_ID, k],
            capture_output=True, text=True
        )
        if p.returncode != 0:
            return None
        try:
            res = json.loads(p.stdout)
        except Exception:
            return None
        v = res.get("data", {}).get("values", {}).get(k)
        if isinstance(v, str):
            try:
                return json.loads(v)
            except Exception:
                return v
        return v

    try:
        n = int(str(get_one("wi_gal_count")).strip())
    except Exception:
        return []
    items = []
    for i in range(n):
        v = get_one("wi_gal_%d" % i)
        if isinstance(v, str) and v.strip():
            items.append(v)
    return items


def load_state():
    out = dict(FALLBACK)
    try:
        vals = state_values()
        if not vals:
            raise RuntimeError("저장값을 하나도 읽지 못했습니다")
        for k in ("wi_couple", "wi_ceremony", "wi_greeting", "wi_accounts", "wi_theme", "wi_notices", "wi_rsvp"):
            raw = vals.get(k)
            if isinstance(raw, str):
                try:
                    out[k] = json.loads(raw)
                except Exception:
                    if raw:
                        out[k] = raw
            elif raw not in (None, ""):
                out[k] = raw
        wi = read_saved_value(vals.get("wi_images"))
        if isinstance(wi, str):
            try:
                wi = json.loads(wi)
            except Exception:
                wi = None
        if not isinstance(wi, dict) or not wi:
            # 너무 커서 못 읽었을 때: 마지막으로 확보한 스냅샷
            if os.path.exists(WI_IMAGES_JSON):
                try:
                    wi = json.load(open(WI_IMAGES_JSON, encoding="utf-8"))
                    print("· wi_images: 최신 읽기 실패 → 스냅샷 사용", WI_IMAGES_JSON, file=sys.stderr)
                except Exception as e:
                    print("· wi_images 스냅샷 실패:", e, file=sys.stderr)
        if isinstance(wi, dict) and wi:
            out["wi_images"] = wi
            print("· wi_images:", {k: (len(v) if hasattr(v, "__len__") else v) for k, v in wi.items()})
        if os.path.exists(STATE_JSON):
            s = json.load(open(STATE_JSON, encoding="utf-8"))
            if "images" in s and s["images"] and not wi:
                out["images"] = s["images"]
        return out
    except Exception as e:
        print("· mini-app state get 실패, state.json 확인:", e, file=sys.stderr)
    if not os.path.exists(STATE_JSON):
        print("· state.json 없음 → FALLBACK 사용", file=sys.stderr)
        return out
    s = json.load(open(STATE_JSON, encoding="utf-8"))
    out.update({k: v for k, v in s.items() if v not in (None, "")})
    return out


def fmt_phone(p):
    """01084981004 → 010-8498-1004 (표시용). 숫자 11자리가 아니면 그대로."""
    d = re.sub(r"\D", "", str(p or ""))
    if len(d) == 11 and d.startswith("01"):
        return d[:3] + "-" + d[3:7] + "-" + d[7:]
    if len(d) == 10 and d.startswith("01"):
        return d[:3] + "-" + d[3:6] + "-" + d[6:]
    return str(p or "")


def js(obj, indent="    "):
    text = json.dumps(obj, ensure_ascii=False, indent=2)
    return "\n".join(indent + line for line in text.splitlines())


st = load_state()
couple = dict(st["wi_couple"])
for k in ("groomPhone", "bridePhone", "groomFatherPhone", "groomMotherPhone",
          "brideFatherPhone", "brideMotherPhone"):
    couple[k] = fmt_phone(couple.get(k, ""))
couple.pop("groomFather", None)  # 신랑 아버지 관련 내용 완전 제거
couple.pop("groomFatherPhone", None)

ceremony = dict(st["wi_ceremony"])
greeting = dict(st["wi_greeting"])
theme = st.get("wi_theme") if st.get("wi_theme") in ("ivory", "rose", "sage") else "ivory"
notices = st.get("wi_notices") if isinstance(st.get("wi_notices"), list) and st.get("wi_notices") else [
    {"title": "식사 안내", "body": "피로연장은 예식장 내 지정 홀에서 12:00 ~ 14:30 이용 가능합니다.\n정성스럽게 준비한 뷔페 식사를 맛있게 즐겨 주세요."},
    {"title": "주차 안내", "body": "대구공업대학교 2시간 무료주차가 지원됩니다.\n웨딩홀 내 비치된 등록기기에 차량번호를 꼭 등록해 주세요."},
    {"title": "답례품 안내", "body": "참석해 주신 모든 분들께 감사한 마음을 담아 작은 답례품을 준비했습니다.\n식사 후 출구 안내 데스크에서 꼭 받아 가세요."}
]

# 계좌: 번호가 실제로 있는 것만 (샘플/빈 계좌 노출 방지)
accounts = {"groom": [], "bride": []}
for side in ("groom", "bride"):
    for a in (st.get("wi_accounts") or {}).get(side, []) or []:
        if isinstance(a, dict) and str(a.get("number", "")).strip():
            accounts[side].append({
                "bank": str(a.get("bank", "")).strip(),
                "number": str(a.get("number", "")).strip(),
                "holder": str(a.get("holder", "")).strip(),
            })
has_any_account = bool(accounts["groom"] or accounts["bride"])

images = dict(st.get("images") or {})

OUTDIR = os.path.dirname(OUT)


def save_data_url(s, base):
    """미니앱에 저장된 data URL 사진을 배포용 파일로 떨어트린다."""
    m = re.match(r"^data:image/([a-zA-Z0-9.+-]+);base64,(.*)$", str(s), re.S)
    if not m:
        return None
    ext = m.group(1).lower()
    if ext in ("jpeg", "jpg"):
        ext = "jpg"
    path = os.path.join(OUTDIR, base + "." + ext)
    with open(path, "wb") as f:
        f.write(base64.b64decode(m.group(2)))
    print("· photo", path, os.path.getsize(path), "bytes")
    return base + "." + ext


# 미니앱 wi_images(지혜 님이 앱에서 올린 사진)를 그대로 살린다
wi = st.get("wi_images") or {}
hero_name = None
if isinstance(wi.get("hero"), str) and wi["hero"].startswith("data:"):
    hero_name = save_data_url(wi["hero"], "hero")
map_name = None
if isinstance(wi.get("map"), str) and wi["map"].startswith("data:"):
    map_name = save_data_url(wi["map"], "map")
gallery_names = []
# 1) 미니앱이 한 장씩 나눠 저장한 사진(wi_gal_0..N) 우선
gal_saved = read_gallery_keys()
if gal_saved:
    print("· wi_gal 사진", len(gal_saved), "장")
for _i, _g in enumerate(gal_saved):
    if _g.startswith("data:"):
        _n = save_data_url(_g, "gal_%02d" % _i)
        if _n:
            gallery_names.append(_n)
    elif re.match(r"^[\w.-]+\.(jpg|jpeg|png|webp)$", _g, re.I):
        gallery_names.append(_g)
# 2) 예전 통짜 wi_images.gallery (읽혔을 때만)
if not gallery_names:
    for _i, _g in enumerate(wi.get("gallery") or [], 1):
        if isinstance(_g, str) and _g.startswith("data:"):
            _n = save_data_url(_g, "gallery-%02d" % _i)
            if _n:
                gallery_names.append(_n)

# 3) 미니앱이 지금 쓰는 파일형 갤러리(gal_01.jpg ~ gal_21.jpg)
#    (wi_images 는 비워졌고 사진은 파일로 배포하므로 이 목록이 기준)
GAL_FILES = ["gal_%02d.jpg" % i for i in range(1, 22)]
if all(os.path.exists(os.path.join(OUTDIR, g)) for g in GAL_FILES):
    gallery_names = GAL_FILES
    print("· 갤러리: 파일", len(GAL_FILES), "장")

gallery = gallery_names or images.get("gallery") or ["gallery1.jpg", "gallery2.jpg", "gallery3.jpg"]
has_map = os.path.exists(MAP_SRC) or os.path.exists(MAP_OUT) or bool(map_name)
if not os.path.exists(MAP_OUT) and images.get("map"):
    print("! images.map 은 있지만 map.jpg 가 없습니다", file=sys.stderr)

OG_TITLE = "{g} ♥ {b} 결혼합니다".format(g=couple["groom"], b=couple["bride"])
OG_DESC = "{y}년 {m}월 {d}일 {wd} 오후 {hh}시 {mm}분 · {venue} {hall}".format(
    y=ceremony["date"][:4], m=int(ceremony["date"][5:7]), d=int(ceremony["date"][8:10]),
    wd="토요일" if __import__("datetime").date(*map(int, ceremony["date"].split("-"))).weekday() == 5 else
       "일요일" if __import__("datetime").date(*map(int, ceremony["date"].split("-"))).weekday() == 6 else "",
    hh=int(ceremony["time"].split(":")[0]) if int(ceremony["time"].split(":")[0]) <= 12 else int(ceremony["time"].split(":")[0]) - 12,
    mm=ceremony["time"].split(":")[1],
    venue=ceremony["venue"], hall=ceremony["hall"],
)

html = open(SRC, encoding="utf-8").read()
orig_len = len(html)


def must(old, new, count=1):
    global html
    if old not in html:
        print("! 치환 실패:", old[:70], file=sys.stderr)
        sys.exit(1)
    html = html.replace(old, new, count)


# ── 1. head: OG / 트위터 / 폰트 / noindex ──────────────────────────
head_marker = '<meta name="theme-color" id="themeColor" content="#FBF7F0">\n'
must(head_marker, head_marker + (
    '<meta name="description" content="' + OG_DESC + '">\n'
    '<meta name="robots" content="noindex, nofollow">\n'
    '<meta property="og:type" content="website">\n'
    '<meta property="og:site_name" content="모바일 청첩장">\n'
    '<meta property="og:locale" content="ko_KR">\n'
    '<meta property="og:title" content="' + OG_TITLE + '">\n'
    '<meta property="og:description" content="' + OG_DESC + '">\n'
    '<meta property="og:url" content="' + SITE + '">\n'
    '<meta property="og:image" content="' + SITE + 'og-image.jpg">\n'
    '<meta property="og:image:secure_url" content="' + SITE + 'og-image.jpg">\n'
    '<meta property="og:image:type" content="image/jpeg">\n'
    '<meta property="og:image:width" content="1200">\n'
    '<meta property="og:image:height" content="630">\n'
    '<meta property="og:image:alt" content="' + OG_TITLE + '">\n'
    '<meta name="twitter:card" content="summary_large_image">\n'
    '<meta name="twitter:title" content="' + OG_TITLE + '">\n'
    '<meta name="twitter:description" content="' + OG_DESC + '">\n'
    '<meta name="twitter:image" content="' + SITE + 'og-image.jpg">\n'
    '<link rel="canonical" href="' + SITE + '">\n'
    '<link rel="preconnect" href="https://fonts.googleapis.com">\n'
    '<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>\n'
    '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Hahmlet:wght@300;400;500;600&display=swap">\n'
    '<link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard/dist/web/static/pretendard-dynamic-subset.css">\n'
))

must("<title>모바일 청첩장</title>", "<title>" + OG_TITLE + "</title>")

# ── 2. DEFAULTS 를 실제 값으로 ────────────────────────────────────
start = html.index("  var DEFAULTS = {")
end = html.index("  var ICON_COPY", start)
defaults_new = (
    "  var DEFAULTS = {\n"
    "    couple: " + js(couple, "    ").lstrip() + ",\n"
    "    ceremony: " + js(ceremony, "    ").lstrip() + ",\n"
    "    greeting: " + js(greeting, "    ").lstrip() + ",\n"
    "    accounts: " + js(accounts, "    ").lstrip() + ",\n"
    "    notices: " + js(notices, "    ").lstrip() + ",\n"
    "    theme: '" + theme + "',\n"
    "    images: {\n"
    "      hero: '" + (hero_name or "hero.jpg") + "',\n"
    "      map: '" + (map_name or "map.jpg") + "',\n"
    "      gallery: " + json.dumps(gallery, ensure_ascii=False) + "\n"
    "    },\n"
    "    rsvp: " + json.dumps(str(st.get("wi_rsvp") or "").strip(), ensure_ascii=False) + "\n"
    "  };\n\n"
)
html = html[:start] + defaults_new + html[end:]

# ── 3. 미니앱 전용 UI 제거: 샘플 안내 리본 ────────────────────────
ribbon_start = html.index('  <div class="ribbon" id="sampleRibbon" hidden>')
ribbon_end = html.index("  <!-- HERO -->", ribbon_start)
html = html[:ribbon_start] + html[ribbon_end:]

# ── 4. 미니앱 전용 UI 제거: '청첩장 수정하기' 버튼 ────────────────
btn_start = html.index('    <button class="edit-link" id="openEdit" type="button">')
btn_end = html.index("    </button>\n", btn_start) + len("    </button>\n")
html = html[:btn_start] + html[btn_end:]

# ── 5. 계좌 섹션: 계좌 없는 측 / 전체 숨김 ───────────────────────
must('  <!-- ACCOUNTS -->\n  <section class="sec reveal">',
     '  <!-- ACCOUNTS -->\n  <section class="sec reveal" id="accSec">')

if not has_any_account:
    # 배포판에는 계좌 정보를 싣지 않는다 (샘플 계좌 사고 방지)
    pass

if not accounts["groom"]:
    must('<div class="acc open" id="acc-groom">', '<div class="acc" id="acc-groom" hidden>')
    must('id="accHead-groom" type="button" aria-expanded="true"',
         'id="accHead-groom" type="button" aria-expanded="false"')
if not accounts["bride"]:
    must('<div class="acc" id="acc-bride">', '<div class="acc" id="acc-bride" hidden>')
else:
    must('<div class="acc" id="acc-bride">', '<div class="acc open" id="acc-bride">')
    must('id="accHead-bride" type="button" aria-expanded="false"',
         'id="accHead-bride" type="button" aria-expanded="true"')

# 열림 상태 초기값도 계좌 유무에 맞춘다 (요청: 기본 전체 펼침)
import re as _re
html = _re.sub(
    r"  var openAcc = \{ groom: (?:true|false), bride: (?:true|false) \};",
    "  var openAcc = { groom: %s, bride: %s };" % (
        "true" if accounts["groom"] else "false",
        "true" if accounts["bride"] else "false"),
    html, count=1)
if "var openAcc = { groom: %s, bride: %s }" % (
        "true" if accounts["groom"] else "false",
        "true" if accounts["bride"] else "false") not in html:
    print("! openAcc 치환 실패", file=sys.stderr)
    sys.exit(1)

guard_old = """      box.classList.toggle('open', !!openAcc[side]);
      head.setAttribute('aria-expanded', openAcc[side] ? 'true' : 'false');
    });
  }
"""
guard_new = """      box.classList.toggle('open', !!openAcc[side]);
      head.setAttribute('aria-expanded', openAcc[side] ? 'true' : 'false');
    });

    var sec = $('#accSec');
    if (sec) {
      var any = (state.accounts.groom || []).length + (state.accounts.bride || []).length > 0;
      sec.hidden = !any;
      ['groom', 'bride'].forEach(function (side) {
        var box = $('#acc-' + side);
        if (box) box.hidden = !((state.accounts[side] || []).length);
      });
    }
  }
"""
must(guard_old, guard_new)

# ── 6. 지도 앱 링크: 일반 모바일 브라우저용 (앱 스킴 + 좌표) ─────
from urllib.parse import quote
query = " ".join(x for x in [ceremony["venue"], ceremony["address"]] if x)
enc = quote(query, safe="")
enc_venue = quote(ceremony["venue"] or "라테라스", safe="")
NAVER_APP_URL = "nmap://place?lat=35.8368204&lng=128.5441951&name=" + enc_venue + "&appname=https://yourbam.github.io/wedding-invitation/"
NAVER_WEB_URL = "https://m.map.naver.com/search2/search.naver?query=" + enc
TMAP_APP_URL = "tmap://route?rGoName=" + enc_venue + "&rGoX=128.5441951&rGoY=35.8368204"

must('<a id="mapNaver" href="https://m.map.naver.com/">',
     '<a id="mapNaver" href="' + NAVER_APP_URL + '">')
must('<a id="mapKakao" href="https://map.kakao.com/">',
     '<a id="mapKakao" href="https://map.kakao.com/link/search/' + enc + '" rel="noopener">')
must('<a id="mapTmap" href="https://www.tmap.co.kr/">',
     '<a id="mapTmap" href="' + TMAP_APP_URL + '">')

must("    var naver = $('#mapNaver');\n    if (naver) naver.href = 'https://m.map.naver.com/search2/search.naver?query=' + enc;",
     "    var naver = $('#mapNaver');\n    if (naver) naver.href = 'nmap://place?lat=35.8368204&lng=128.5441951&name=' + encodeURIComponent(c.venue || '라테라스') + '&appname=https://yourbam.github.io/wedding-invitation/';")

must("    if (tmap) {\n      tmap.href = 'https://www.tmap.co.kr/';\n    }",
     "    if (tmap) {\n      var isIOS = /iPhone|iPad|iPod/i.test(navigator.userAgent || '');\n      var vn = encodeURIComponent(c.venue || '라테라스');\n      tmap.href = isIOS ? ('tmap://route?rGoName=' + vn + '&rGoX=128.5441951&rGoY=35.8368204') : ('tmap://route?goalname=' + vn + '&goalx=128.5441951&goaly=35.8368204');\n    }")

must("""    if (tmap) tmap.addEventListener('click', function () {
      var c = state.ceremony;
      copyText([c.venue, c.hall, c.address].filter(Boolean).join(' '),
        '주소를 복사했어요. 앱 안에서는 티맵 바로 열기가 제한될 수 있어 붙여넣어 검색해 주세요.', $('#venueAddr'));
    });""",
     """    var naverBtn = $('#mapNaver');
    if (naverBtn) naverBtn.addEventListener('click', function () {
      var c = state.ceremony;
      var q = encodeURIComponent([c.venue, c.address].filter(Boolean).join(' '));
      setTimeout(function () {
        if (!document.hidden) location.href = 'https://m.map.naver.com/search2/search.naver?query=' + q;
      }, 1500);
    });

    if (tmap) tmap.addEventListener('click', function () {
      var c = state.ceremony;
      copyText([c.venue, c.hall, c.address].filter(Boolean).join(' '),
        '주소를 복사했어요. 티맵이 열리지 않으면 붙여넣어 검색해 주세요.', $('#venueAddr'));
    });""")

# ── 6-1. 복사: HTTPS(깃허브 페이지)에서는 clipboard API 우선 ───────
copy_old = """    if (legacyCopy(text)) { done(); return };
    manual();
  }
"""
copy_old = copy_old.replace("return }", "return }")
copy_src = """    if (legacyCopy(text)) { done(); return; }
    manual();
  }
"""
copy_new = """    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, function () {
        if (legacyCopy(text)) { done(); } else { manual(); }
      });
      return;
    }
    if (legacyCopy(text)) { done(); return; }
    manual();
  }
"""
must(copy_src, copy_new)

# ── 7. 배경음악 mp3 연결 ────────────────────────────────────────
if os.path.exists("downloads/wedding-gh-pages/bgm.mp3"):
    plain = '<audio id="bgmAudio" loop preload="none" playsinline></audio>'
    withsrc = '<audio id="bgmAudio" src="bgm.mp3" loop preload="none" playsinline></audio>'
    if plain in html:
        must(plain, withsrc)
    elif 'id="bgmAudio" src="bgm.mp3"' not in html:
        print("! audio 태그를 찾지 못했습니다", file=sys.stderr)
        sys.exit(1)
else:
    print("! bgm.mp3 없음 → 배경음악 미연결", file=sys.stderr)

# ── 8. 자바스크립트가 돌기 전 정적 텍스트도 실제 값으로 ──────────
WEEK_KO = ["월요일", "화요일", "수요일", "목요일", "금요일", "토요일", "일요일"]
import datetime
d = datetime.date(*map(int, ceremony["date"].split("-")))
mins = "" if ceremony["time"].endswith(":00") else " " + str(int(ceremony["time"].split(":")[1])) + "분"
date_line = "{y}년 {mo}월 {dd}일 {wd} · 오후 {h}시{mi}".format(
    y=d.year, mo=d.month, dd=d.day, wd=WEEK_KO[d.weekday()],
    h=(int(ceremony["time"].split(":")[0]) - 12) if int(ceremony["time"].split(":")[0]) > 12 else int(ceremony["time"].split(":")[0]),
    mi=mins,
)

TEXT_SWAPS = [
    ('<span id="groomParents">김영수 · 박미정</span>의 아들 <b id="groomFullName">김민수</b>',
     '<span id="groomParents">' + couple.get("groomMother", "") + '</span>의 아들 <b id="groomFullName">' + couple["groom"] + '</b>'),
    ('<span id="brideParents">이정환 · 최은영</span>의 딸 <b id="brideFullName">이서연</b>',
     '<span id="brideParents">' + " · ".join(x for x in [couple.get("brideFather", ""), couple.get("brideMother", "")] if x) +
     '</span>의 딸 <b id="brideFullName">' + couple["bride"] + '</b>'),
    ('<p class="nm" id="contactGroomName">김민수</p>', '<p class="nm" id="contactGroomName">' + couple["groom"] + '</p>'),
    ('<p class="nm" id="contactBrideName">이서연</p>', '<p class="nm" id="contactBrideName">' + couple["bride"] + '</p>'),
    ('<p class="foot-names" id="footNames">김민수 · 이서연</p>',
     '<p class="foot-names" id="footNames">' + couple["groom"] + " · " + couple["bride"] + '</p>'),
    ('<span id="groomNameShort">민수</span>', '<span id="groomNameShort">' + couple["groom"][1:] + '</span>'),
    ('<span id="brideNameShort">서연</span>', '<span id="brideNameShort">' + couple["bride"][1:] + '</span>'),
    ('<p class="hero-date" id="heroDate">2026년 5월 16일 토요일 · 오후 1시</p>',
     '<p class="hero-date" id="heroDate">' + date_line + '</p>'),
    ('<p class="hero-venue" id="heroVenue">라테라스 웨딩홀 3층 그랜드홀</p>',
     '<p class="hero-venue" id="heroVenue">' + ceremony["venue"] + " " + ceremony["hall"] + '</p>'),
    ('<span class="hero-badge" id="ddayBadge">D-164</span>', '<span class="hero-badge" id="ddayBadge">D-114</span>'),
    ('<p class="cal-title" id="calTitle">2026년 <b>5월</b></p>',
     '<p class="cal-title" id="calTitle">' + str(d.year) + '년 <b>' + str(d.month) + '월</b></p>'),
    ('<p class="cal-note" id="calNote">2026년 5월 16일 토요일 · 오후 1시</p>',
     '<p class="cal-note" id="calNote">' + date_line + '</p>'),
    ('<p class="venue-name" id="venueName">라테라스 웨딩홀</p>',
     '<p class="venue-name" id="venueName">' + ceremony["venue"] + '</p>'),
    ('<p class="venue-hall" id="venueHall">3층 그랜드홀</p>',
     '<p class="venue-hall" id="venueHall">' + ceremony["hall"] + '</p>'),
    ('<p class="venue-addr" id="venueAddr">서울특별시 강남구 언주로 331</p>',
     '<p class="venue-addr" id="venueAddr">' + ceremony["address"] + '</p>'),
    ('<p id="trSubway">3호선 압구정역 3번 출구에서 도보 5분</p>',
     '<p id="trSubway">' + ceremony["subway"] + '</p>'),
    ('<p id="trBus">압구정역 정류장 하차 · 143, 362, 4318번</p>',
     '<p id="trBus">' + ceremony["bus"] + '</p>'),
    ('<p id="trParking">건물 지하 1~2층 · 2시간 무료 (차량 300대)</p>',
     '<p id="trParking">' + ceremony["parking"] + '</p>'),
    ('<p class="greeting" id="greetingText"></p>',
     '<p class="greeting" id="greetingText">' + greeting["message"] + '</p>'),
]
for old, new in TEXT_SWAPS:
    must(old, new)

# 혼주 연락처 정적 값
must('<span class="p-name" id="gmName">박미정</span>',
     '<span class="p-name" id="gmName">' + couple.get("groomMother", "") + '</span>')
must('<span class="p-name" id="bfName">이정환</span>',
     '<span class="p-name" id="bfName">' + couple.get("brideFather", "") + '</span>')
must('<span class="p-name" id="bmName">최은영</span>',
     '<span class="p-name" id="bmName">' + couple.get("brideMother", "") + '</span>')

open(OUT, "w", encoding="utf-8").write(html)
print("wrote", OUT, orig_len, "->", len(html))

# ── 8. 약도 이미지 복사 ──────────────────────────────────────────
if has_map:
    if not map_name and os.path.exists(MAP_SRC):
        shutil.copyfile(MAP_SRC, MAP_OUT)
        print("copied", MAP_OUT, os.path.getsize(MAP_OUT), "bytes")
    else:
        print("map:", os.path.getsize(MAP_OUT) if os.path.exists(MAP_OUT) else "none", "bytes")
else:
    print("! map.jpg 없음 → 약도 미포함", file=sys.stderr)

print("accounts:", {k: len(v) for k, v in accounts.items()}, "| theme:", theme)
