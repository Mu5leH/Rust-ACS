#!/usr/bin/env bash
set -euo pipefail

# Rust-ACS (Pure Rust) — Installer otomatis Linux / Armbian (systemd)
# Deteksi arsitektur otomatis: x86_64 / amd64 / aarch64 / arm64

INSTALL_DIR="/opt/rust-acs"
SERVICE_NAME="rust-acs"
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
TMP_DIR="$(mktemp -d)"
trap 'rm -rf "$TMP_DIR"' EXIT

log() { echo "[install] $*"; }
die() { echo "ERROR: $*" >&2; exit 1; }

if [ "$(id -u)" -ne 0 ]; then
  die "Jalankan installer ini sebagai root: sudo bash $0"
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
    die "Arsitektur tidak didukung: $RAW_ARCH (didukung: x86_64/amd64, aarch64/arm64)"
    ;;
esac

log "Terdeteksi arsitektur: $RAW_ARCH (target: $BIN_ARCH)"

# --- 2. Cari binary sesuai arsitektur (atau build otomatis jika belum ada) ---
binary_matches_arch() {
  local bin="$1"
  local info=""

  if command -v readelf >/dev/null 2>&1; then
    info="$(readelf -h "$bin" 2>/dev/null | awk -F: '/Machine:/{print $2}' || true)"
  elif command -v file >/dev/null 2>&1; then
    info="$(file -b "$bin" 2>/dev/null || true)"
  else
    return 0
  fi

  [ -z "$info" ] && return 0

  case "$BIN_ARCH:$info" in
    x86_64:*X86-64*|x86_64:*x86-64*) return 0 ;;
    aarch64:*AArch64*|aarch64:*aarch64*) return 0 ;;
    *) return 1 ;;
  esac
}

find_binary() {
  local candidates=(
    "${RUST_ACS_BIN:-${RUST_TR069_BIN:-}}"
    "$SCRIPT_DIR/rust-acs"
    "$SCRIPT_DIR/rust-acs-linux-$BIN_ARCH"
    "$SCRIPT_DIR/rust-acs-linux-$ALT_ARCH"
    "$SCRIPT_DIR/dist/rust-acs-linux-$BIN_ARCH"
    "$SCRIPT_DIR/dist/rust-acs-linux-$ALT_ARCH"
    "$SCRIPT_DIR/dist/rust-acs"
  )
  local c
  for c in "${candidates[@]}"; do
    if [ -n "$c" ] && [ -f "$c" ]; then
      if binary_matches_arch "$c"; then
        echo "$c"
        return 0
      else
        log "Lewati binary arsitektur tidak cocok: $c" >&2
      fi
    fi
  done
  return 1
}

find_cargo() {
  local c
  c="$(command -v cargo 2>/dev/null || true)"
  [ -n "$c" ] && { echo "$c"; return 0; }

  for c in "$HOME/.cargo/bin/cargo" /root/.cargo/bin/cargo; do
    [ -x "$c" ] && { echo "$c"; return 0; }
  done

  if [ -n "${SUDO_USER:-}" ]; then
    local USER_HOME
    USER_HOME="$(getent passwd "$SUDO_USER" | cut -d: -f6 || true)"
    if [ -n "$USER_HOME" ] && [ -x "$USER_HOME/.cargo/bin/cargo" ]; then
      echo "$USER_HOME/.cargo/bin/cargo"
      return 0
    fi
  fi
  return 1
}

install_build_prereqs() {
  local need_pkg=0
  command -v curl >/dev/null 2>&1 || need_pkg=1
  if ! command -v cc >/dev/null 2>&1 && ! command -v gcc >/dev/null 2>&1; then
    need_pkg=1
  fi
  [ "$need_pkg" -eq 0 ] && return 0

  log "Menginstal dependensi build (curl + compiler C)..."
  if command -v apt-get >/dev/null 2>&1; then
    export DEBIAN_FRONTEND=noninteractive
    apt-get update -y
    apt-get install -y ca-certificates curl build-essential
  elif command -v dnf >/dev/null 2>&1; then
    dnf install -y ca-certificates curl gcc gcc-c++ make
  elif command -v yum >/dev/null 2>&1; then
    yum install -y ca-certificates curl gcc gcc-c++ make
  elif command -v apk >/dev/null 2>&1; then
    apk add --no-cache ca-certificates curl build-base
  elif command -v pacman >/dev/null 2>&1; then
    pacman -Sy --noconfirm ca-certificates curl base-devel
  else
    die "curl/compiler C belum tersedia dan package manager tidak dikenal. Install manual: curl, ca-certificates, gcc/make."
  fi
}

install_rust_toolchain() {
  install_build_prereqs
  command -v curl >/dev/null 2>&1 || die "curl tidak tersedia untuk menginstal Rust toolchain."

  local cargo_home="${CARGO_HOME:-$HOME/.cargo}"
  local rustup_home="${RUSTUP_HOME:-$HOME/.rustup}"

  log "Rust toolchain belum terpasang, menginstal via rustup..."
  curl --proto '=https' --tlsv1.2 -fsSL https://sh.rustup.rs | \
    CARGO_HOME="$cargo_home" RUSTUP_HOME="$rustup_home" sh -s -- -y --profile minimal --default-toolchain stable
}

forgejo_latest_asset_url() {
  local base="https://forgejo.fajriyandi.com/Yandi/Rust-ACS"
  local final tag

  command -v curl >/dev/null 2>&1 || return 1
  final="$(curl -fsSIL -o /dev/null -w '%{url_effective}' "$base/releases/latest" 2>/dev/null || true)"
  case "$final" in
    */releases/tag/*)
      tag="${final##*/}"
      [ -n "$tag" ] && echo "$base/releases/download/$tag/rust-acs-linux-$BIN_ARCH"
      ;;
  esac
}

download_prebuilt() {
  local asset="rust-acs-linux-$BIN_ARCH"
  local out="$TMP_DIR/$asset"
  local urls=() forgejo_url

  if [ -n "${RUST_ACS_BIN_URL:-}" ]; then
    urls+=("$RUST_ACS_BIN_URL")
  elif [ -n "${RUST_ACS_RELEASE_BASE:-}" ]; then
    urls+=("${RUST_ACS_RELEASE_BASE%/}/$asset")
  else
    urls+=("https://github.com/fajriyandi/Rust-ACS/releases/latest/download/$asset")
    forgejo_url="$(forgejo_latest_asset_url || true)"
    [ -n "$forgejo_url" ] && urls+=("$forgejo_url")
  fi

  if ! command -v curl >/dev/null 2>&1 && ! command -v wget >/dev/null 2>&1; then
    install_build_prereqs
  fi

  local url
  for url in "${urls[@]}"; do
    log "Mencoba mengunduh binary prebuilt ($BIN_ARCH): $url"
    rm -f "$out"
    if command -v curl >/dev/null 2>&1; then
      if ! curl --proto '=https' --tlsv1.2 -fL --retry 2 --connect-timeout 15 -o "$out" "$url"; then
        log "Binary prebuilt tidak tersedia di $url"
        continue
      fi
    else
      if ! wget -q -O "$out" "$url"; then
        log "Binary prebuilt tidak tersedia di $url"
        continue
      fi
    fi

    if [ ! -s "$out" ] || ! binary_matches_arch "$out"; then
      log "Binary unduhan tidak valid / arsitektur tidak cocok: $url"
      rm -f "$out"
      continue
    fi

    chmod +x "$out"
    echo "$out"
    return 0
  done
  return 1
}

BIN_SRC="$(find_binary || true)"

if [ -z "$BIN_SRC" ] && [ "${RUST_ACS_FORCE_BUILD:-0}" != "1" ]; then
  BIN_SRC="$(download_prebuilt || true)"
fi

if [ -z "$BIN_SRC" ] && [ -f "$SCRIPT_DIR/Cargo.toml" ]; then
  CARGO_BIN="$(find_cargo || true)"
  if [ -z "$CARGO_BIN" ]; then
    install_rust_toolchain
    CARGO_BIN="$(find_cargo || true)"
    [ -n "$CARGO_BIN" ] || CARGO_BIN="${CARGO_HOME:-$HOME/.cargo}/bin/cargo"
  fi
  [ -x "$CARGO_BIN" ] || die "cargo tidak ditemukan setelah instalasi Rust toolchain."

  log "Build/update binary dari source (release)..."
  if ! (cd "$SCRIPT_DIR" && if [ -f Cargo.lock ]; then "$CARGO_BIN" build --release --locked; else "$CARGO_BIN" build --release; fi); then
    die "Build release gagal. Pastikan koneksi internet tersedia dan dependensi build terpasang."
  fi
  BIN_SRC="$SCRIPT_DIR/target/release/rust-acs"
fi

if [ -z "$BIN_SRC" ] || [ ! -f "$BIN_SRC" ]; then
  echo "Binary rust-acs untuk arsitektur $BIN_ARCH tidak ditemukan." >&2
  echo "Jalankan installer dari dalam folder repo Rust-ACS (pastikan ada Cargo.toml)," >&2
  echo "atau set RUST_ACS_BIN=/path/ke/rust-acs / RUST_ACS_BIN_URL=<url binary>." >&2
  echo "Catatan: binary prebuilt diunduh dari GitHub Releases; jika gagal, installer build otomatis dari source (butuh internet untuk rustup + crate)." >&2
  echo "Gunakan RUST_ACS_FORCE_BUILD=1 untuk memaksa build dari source." >&2
  exit 1
fi

binary_matches_arch "$BIN_SRC" || die "Binary $BIN_SRC bukan untuk arsitektur $BIN_ARCH."

log "Menggunakan binary: $BIN_SRC"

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
mkdir -p /etc/systemd/system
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

if command -v systemctl >/dev/null 2>&1 && [ -d /run/systemd/system ]; then
  systemctl daemon-reload
  systemctl enable "$SERVICE_NAME"
  systemctl restart "$SERVICE_NAME"
  systemctl status "$SERVICE_NAME" --no-pager || true
else
  log "systemd tidak aktif di lingkungan ini; service tidak dijalankan otomatis."
  log "Jalankan manual: DB_PATH=$INSTALL_DIR/rust-acs.db PROFILES_DIR=$INSTALL_DIR/profiles $INSTALL_DIR/rust-acs"
fi

IP_ADDR="$(hostname -I 2>/dev/null | awk '{print $1}' || true)"
[ -z "$IP_ADDR" ] && IP_ADDR="<IP-SERVER>"
log "Selesai! Admin UI: http://${IP_ADDR}:15100 | CWMP: :7547 | NBI: :7557"
