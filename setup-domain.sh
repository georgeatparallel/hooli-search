#!/usr/bin/env bash
# Map https://hooli.com (port-free & locally trusted TLS!) -> 127.0.0.1:4790 / 4789 on macOS.
# - Adds 127.0.0.1 hooli.com www.hooli.com to /etc/hosts (IPv4 loopback only)
# - Generates an Apple-compliant local Root CA + 395-day SAN leaf cert in ./certs/
# - Trusts the local Root CA in macOS System Keychain (removes "Not Secure" in Safari/Search Browser)
# - Forwards loopback port 80 -> 4789 and 443 -> 4790 via macOS pf (zero extra daemons)
# - Installs a LaunchDaemon so pf rules reload automatically on reboot
# Run with: sudo ./setup-domain.sh

set -euo pipefail

if [[ "${EUID}" -ne 0 ]]; then
  echo "Please run with sudo: sudo $0" >&2
  exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OWNER_USER="${SUDO_USER:-$(stat -f '%Su' "${SCRIPT_DIR}")}"
OWNER_UID="$(id -u "${OWNER_USER}")"
PORT="${AI_SEARCH_BROWSER_PORT:-4789}"
HTTPS_PORT="${HOOLI_HTTPS_PORT:-4790}"
CERTS_DIR="${SCRIPT_DIR}/certs"
CA_KEY="${CERTS_DIR}/hooli-ca.key"
CA_CRT="${CERTS_DIR}/hooli-ca.crt"
LEAF_KEY="${CERTS_DIR}/hooli.key"
LEAF_CSR="${CERTS_DIR}/hooli.csr"
LEAF_CRT="${CERTS_DIR}/hooli.crt"
ANCHOR_NAME="com.local.hooli"
ANCHOR_FILE="/etc/pf.anchors/${ANCHOR_NAME}"
PF_CONF="/etc/pf.conf"
DAEMON_PLIST="/Library/LaunchDaemons/${ANCHOR_NAME}-pf.plist"
HOSTS_FILE="/etc/hosts"
HOSTS_MARKER="# hooli-local-search"

# 1. /etc/hosts (IPv4 only so requests hit 127.0.0.1)
if grep -q "${HOSTS_MARKER}" "${HOSTS_FILE}"; then
  echo "/etc/hosts already has hooli.com"
else
  printf '\n127.0.0.1 hooli.com www.hooli.com %s\n' "${HOSTS_MARKER}" >> "${HOSTS_FILE}"
  echo "Added hooli.com -> 127.0.0.1 to /etc/hosts"
fi
dscacheutil -flushcache 2>/dev/null || true
killall -HUP mDNSResponder 2>/dev/null || true

# 2. Local Root CA + Apple-compliant 395-day leaf cert for hooli.com
mkdir -p "${CERTS_DIR}"
if [[ ! -f "${CA_KEY}" || ! -f "${CA_CRT}" ]]; then
  echo "Generating Hooli Local Root CA..."
  openssl req -x509 -newkey rsa:2048 -nodes -sha256 -days 3650 \
    -keyout "${CA_KEY}" -out "${CA_CRT}" \
    -subj "/CN=Hooli Local Root CA/O=Hooli Local" \
    -addext "basicConstraints=critical,CA:TRUE" \
    -addext "keyUsage=critical,keyCertSign,cRLSign" \
    2>/dev/null
fi

if [[ ! -f "${LEAF_KEY}" || ! -f "${LEAF_CRT}" ]]; then
  echo "Generating 395-day TLS certificate for hooli.com..."
  EXT_CFG="$(mktemp)"
  cat > "${EXT_CFG}" <<'EOF'
authorityKeyIdentifier=keyid,issuer
basicConstraints=critical,CA:FALSE
keyUsage=critical,digitalSignature,keyEncipherment
extendedKeyUsage=serverAuth
subjectAltName=DNS:hooli.com,DNS:www.hooli.com,DNS:hooli.localhost,IP:127.0.0.1
EOF
  openssl req -newkey rsa:2048 -nodes -sha256 \
    -keyout "${LEAF_KEY}" -out "${LEAF_CSR}" \
    -subj "/CN=hooli.com/O=Hooli Local" \
    2>/dev/null
  openssl x509 -req -in "${LEAF_CSR}" -CA "${CA_CRT}" -CAkey "${CA_KEY}" -CAcreateserial \
    -out "${LEAF_CRT}" -days 395 -sha256 -extfile "${EXT_CFG}" \
    2>/dev/null
  rm -f "${EXT_CFG}" "${LEAF_CSR}" "${CERTS_DIR}/hooli-ca.srl"
fi

chown -R "${OWNER_USER}:staff" "${CERTS_DIR}"
chmod 700 "${CERTS_DIR}"
chmod 600 "${CA_KEY}" "${LEAF_KEY}"
chmod 644 "${CA_CRT}" "${LEAF_CRT}"

# Trust our local Root CA in macOS System Keychain (idempotent)
security add-trusted-cert -d -r trustRoot -k /Library/Keychains/System.keychain "${CA_CRT}"
echo "Trusted Hooli Local Root CA in macOS System Keychain"

# 3. pf anchor file (loopback port 80 -> 4789 AND 443 -> 4790)
cat > "${ANCHOR_FILE}" <<EOF
rdr pass on lo0 inet proto tcp from any to 127.0.0.1 port 80 -> 127.0.0.1 port ${PORT}
rdr pass on lo0 inet proto tcp from any to 127.0.0.1 port 443 -> 127.0.0.1 port ${HTTPS_PORT}
rdr pass on lo0 inet proto tcp from 127.0.0.1 to 127.0.0.1 port ${PORT} -> 127.0.0.1 port ${PORT}
EOF
chmod 644 "${ANCHOR_FILE}"

# 4. Register anchor in /etc/pf.conf (preserving translation-before-filter rule order)
if ! grep -q "rdr-anchor \"${ANCHOR_NAME}\"" "${PF_CONF}"; then
  cp "${PF_CONF}" "${PF_CONF}.bak.hooli"
  python3 - "${PF_CONF}" "${ANCHOR_NAME}" "${ANCHOR_FILE}" <<'PY'
import sys
pf_path, name, anchor_file = sys.argv[1:4]
text = open(pf_path, "r", encoding="utf-8").read()
rdr_line = f'rdr-anchor "{name}"'
load_line = f'load anchor "{name}" from "{anchor_file}"'

lines = text.splitlines()
out = []
inserted_rdr = False
for line in lines:
    out.append(line)
    if not inserted_rdr and line.strip() == 'rdr-anchor "com.apple/*"':
        out.append(rdr_line)
        inserted_rdr = True
if not inserted_rdr:
    out.insert(0, rdr_line)
if load_line not in out:
    out.append(load_line)

open(pf_path, "w", encoding="utf-8").write("\n".join(out) + "\n")
PY
fi

if ! pfctl -nf "${PF_CONF}" 2>/dev/null; then
  echo "pf.conf validation failed — restoring backup!" >&2
  [[ -f "${PF_CONF}.bak.hooli" ]] && mv "${PF_CONF}.bak.hooli" "${PF_CONF}"
  exit 1
fi

pfctl -f "${PF_CONF}" 2>/dev/null || true
pfctl -e 2>/dev/null || true

# 5. LaunchDaemon so loopback port-forwarding survives reboot
cat > "${DAEMON_PLIST}" <<EOF
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${ANCHOR_NAME}-pf</string>
  <key>ProgramArguments</key>
  <array>
    <string>/sbin/pfctl</string>
    <string>-ef</string>
    <string>${PF_CONF}</string>
  </array>
  <key>RunAtLoad</key>
  <true/>
</dict>
</plist>
EOF
chmod 644 "${DAEMON_PLIST}"
chown root:wheel "${DAEMON_PLIST}"
launchctl bootout system/"${ANCHOR_NAME}-pf" 2>/dev/null || true
launchctl bootstrap system "${DAEMON_PLIST}" 2>/dev/null || true

# 6. Restart user Hooli server so it binds TLS port 4790 immediately
launchctl kickstart -k "gui/${OWNER_UID}/com.local.hooli-search" 2>/dev/null || true
sleep 0.6

# 7. Verify trusted HTTPS live (NO -k flag — verifies real macOS Keychain trust!)
echo ""
echo "Verifying trusted https://hooli.com/health ..."
if /usr/bin/curl -sS -m 4 https://hooli.com/health; then
  echo ""
  echo ""
  echo "Done! Set your browser's custom search engine URL to:"
  echo "  https://hooli.com/search?q=%s"
else
  echo "Could not verify https://hooli.com/health — make sure the Hooli server is running on 127.0.0.1:${PORT}." >&2
  exit 1
fi
