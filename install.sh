#!/usr/bin/env bash
set -euo pipefail

# Rust-ACS (Pure Rust) — Installer otomatis Linux / Armbian (systemd)
# Deteksi arsitektur otomatis: x86_64 / amd64 / aarch64 / arm64

INSTALL_DIR="/opt/rust-acs"
SERVICE_NAME="rust-acs"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

if [ "$(id -u)" -ne 0 ]; then
  echo "Jalankan installer ini sebagai root: sudo bash $0"
  exit 1
fi

# --- 1. Deteksi arsitektur otomatis ---
RAW_ARCH="$(uname -m)"
case "$RAW_ARCH" in
  x86_64|amd64)
    BIN_ARCH="x86_64"
    ALT_ARCH="amd64"
    ;;
  aarch64|arm64)
    BIN_ARCH="aarch64"
    ALT_ARCH="arm64"
    ;;
  *)
    echo "Arsitektur tidak didukung: $RAW_ARCH (didukung: x86_64/amd64, aarch64/arm64)"
    exit 1
    ;;
esac

echo "Terdeteksi arsitektur: $RAW_ARCH (target: $BIN_ARCH)"

# --- 2. Cari binary sesuai arsitektur (atau build otomatis jika belum ada) ---
find_binary() {
  local candidates=(
    "${RUST_ACS_BIN:-}"
    "$SCRIPT_DIR/rust-acs"
    "$SCRIPT_DIR/rust-acs-linux-$BIN_ARCH"
    "$SCRIPT_DIR/rust-acs-linux-$ALT_ARCH"
    "$SCRIPT_DIR/dist/rust-acs-linux-$BIN_ARCH"
    "$SCRIPT_DIR/dist/rust-acs-linux-$ALT_ARCH"
    "$SCRIPT_DIR/target/release/rust-acs"
    "$SCRIPT_DIR/dist/rust-acs"
  )
  for c in "${candidates[@]}"; do
    [ -n "$c" ] && [ -f "$c" ] && { echo "$c"; return 0; }
  done
  return 1
}

BIN_SRC="$(find_binary || true)"

if [ -z "$BIN_SRC" ] && [ -f "$SCRIPT_DIR/Cargo.toml" ]; then
  CARGO_BIN="$(command -v cargo || true)"
  [ -z "$CARGO_BIN" ] && [ -x "$HOME/.cargo/bin/cargo" ] && CARGO_BIN="$HOME/.cargo/bin/cargo"
  if [ -z "$CARGO_BIN" ] && [ -n "${SUDO_USER:-}" ]; then
    USER_HOME="$(getent passwd "$SUDO_USER" | cut -d: -f6 || true)"
    [ -n "$USER_HOME" ] && [ -x "$USER_HOME/.cargo/bin/cargo" ] && CARGO_BIN="$USER_HOME/.cargo/bin/cargo"
  fi
  if [ -n "$CARGO_BIN" ]; then
    echo "Binary belum tersedia, build otomatis dari source..."
    (cd "$SCRIPT_DIR" && "$CARGO_BIN" build --release)
    BIN_SRC="$SCRIPT_DIR/target/release/rust-acs"
  fi
fi

if [ -z "$BIN_SRC" ] || [ ! -f "$BIN_SRC" ]; then
  echo "Binary rust-acs untuk arsitektur $BIN_ARCH tidak ditemukan."
  echo "Pastikan Anda menjalankan installer dari dalam folder repo Rust-ACS,"
  echo "atau set RUST_ACS_BIN=/path/ke/rust-acs."
  exit 1
fi

echo "Menggunakan binary: $BIN_SRC"

# --- 3. Install binary & profiles ---
mkdir -p "$INSTALL_DIR/profiles"
install -m 0755 "$BIN_SRC" "$INSTALL_DIR/rust-acs"

PROFILE_SRC=""
for p in "$SCRIPT_DIR/profiles/indonesian_onts.toml"; do
  if [ -f "$p" ]; then PROFILE_SRC="$p"; break; fi
done
if [ -n "$PROFILE_SRC" ]; then
  cp "$PROFILE_SRC" "$INSTALL_DIR/profiles/indonesian_onts.toml"
fi

# --- 4. Buat & jalankan systemd service ---
cat >"/etc/systemd/system/${SERVICE_NAME}.service" <<UNIT
[Unit]
Description=Rust-ACS Pure Rust ACS Server
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
WorkingDirectory=$INSTALL_DIR
Environment="CWMP_PORT=7547"
Environment="NBI_PORT=7557"
Environment="ADMIN_PORT=15100"
Environment="DB_PATH=$INSTALL_DIR/rust-acs.db"
Environment="PROFILES_DIR=$INSTALL_DIR/profiles"
ExecStart=$INSTALL_DIR/rust-acs
Restart=always
RestartSec=3
LimitNOFILE=65535

[Install]
WantedBy=multi-user.target
UNIT

systemctl daemon-reload
systemctl enable "$SERVICE_NAME"
systemctl restart "$SERVICE_NAME"
systemctl status "$SERVICE_NAME" --no-pager || true

IP_ADDR="$(hostname -I 2>/dev/null | awk '{print $1}')"
[ -z "$IP_ADDR" ] && IP_ADDR="<IP-SERVER>"
echo "Selesai! Admin UI: http://${IP_ADDR}:15100 | CWMP: :7547 | NBI: :7557"
