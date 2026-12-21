#!/usr/bin/env bash
# Undo setup-domain.sh (removes hooli.com from /etc/hosts, pf, LaunchDaemons, and System Keychain).
# Run with: sudo ./remove-domain.sh

set -euo pipefail

if [[ "${EUID}" -ne 0 ]]; then
  echo "Please run with sudo: sudo $0" >&2
  exit 1
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ANCHOR_NAME="com.local.hooli"
ANCHOR_FILE="/etc/pf.anchors/${ANCHOR_NAME}"
PF_CONF="/etc/pf.conf"
DAEMON_PLIST="/Library/LaunchDaemons/${ANCHOR_NAME}-pf.plist"
HOSTS_FILE="/etc/hosts"
HOSTS_MARKER="# hooli-local-search"

launchctl bootout system/"${ANCHOR_NAME}-pf" 2>/dev/null || true
rm -f "${DAEMON_PLIST}" "${ANCHOR_FILE}"

if grep -q "${HOSTS_MARKER}" "${HOSTS_FILE}"; then
  grep -v "${HOSTS_MARKER}" "${HOSTS_FILE}" > "${HOSTS_FILE}.tmp" && mv "${HOSTS_FILE}.tmp" "${HOSTS_FILE}"
  chmod 644 "${HOSTS_FILE}"
fi

if grep -q "${ANCHOR_NAME}" "${PF_CONF}"; then
  grep -v "${ANCHOR_NAME}" "${PF_CONF}" > "${PF_CONF}.tmp" && mv "${PF_CONF}.tmp" "${PF_CONF}"
  chmod 644 "${PF_CONF}"
fi

security delete-certificate -c "Hooli Local Root CA" /Library/Keychains/System.keychain 2>/dev/null || true
rm -rf "${SCRIPT_DIR}/certs"

pfctl -f "${PF_CONF}" 2>/dev/null || true
dscacheutil -flushcache 2>/dev/null || true
killall -HUP mDNSResponder 2>/dev/null || true

echo "Removed hooli.com local domain, TLS certificate, and port redirects."
