use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::path::Path;

const EMBEDDED_PROFILES: &str = include_str!("../../profiles/indonesian_onts.toml");

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct ProfileFile {
    pub profiles: Vec<VendorProfile>,
}

#[derive(Debug, Clone, Deserialize, Serialize)]
pub struct VendorProfile {
    pub id: String,
    pub name: String,
    #[serde(default)]
    pub match_manufacturers: Vec<String>,
    #[serde(default)]
    pub match_models: Vec<String>,
    #[serde(default)]
    pub match_ouis: Vec<String>,
    #[serde(default)]
    pub rx_power_paths: Vec<String>,
    #[serde(default)]
    pub tx_power_paths: Vec<String>,
    #[serde(default)]
    pub temperature_paths: Vec<String>,
    #[serde(default)]
    pub pon_mode_paths: Vec<String>,
    #[serde(default)]
    pub wlan_ssid_paths: Vec<String>,
    #[serde(default)]
    pub wlan_password_paths: Vec<String>,
    #[serde(default)]
    pub pppoe_user_paths: Vec<String>,
    #[serde(default)]
    pub pppoe_pass_paths: Vec<String>,
    #[serde(default)]
    pub pppoe_ip_paths: Vec<String>,
    #[serde(default)]
    pub vlan_paths: Vec<String>,
    #[serde(default)]
    pub active_devices_paths: Vec<String>,
    #[serde(default)]
    pub uptime_paths: Vec<String>,
    #[serde(default)]
    pub super_admin_user_paths: Vec<String>,
    #[serde(default)]
    pub super_admin_pass_paths: Vec<String>,
}

#[derive(Debug, Clone, Default, Serialize)]
pub struct NormalizedTelemetry {
    pub vendor_profile: String,
    pub rx_power: Option<f64>,
    pub tx_power: Option<f64>,
    pub temperature: Option<f64>,
    pub pon_mode: String,
    pub pon_mac: String,
    pub wlan_ssid: String,
    pub wlan_password: String,
    pub pppoe_username: String,
    pub pppoe_ip: String,
    pub wan_mac: String,
    pub vlan_id: String,
    pub active_devices: i64,
    pub uptime_seconds: i64,
}

#[derive(Debug, Clone)]
pub struct VendorEngine {
    pub profiles: Vec<VendorProfile>,
}

impl VendorEngine {
    pub fn load(profiles_dir: Option<&str>) -> Self {
        let mut profiles = Vec::new();
        if let Some(dir) = profiles_dir {
            let p = Path::new(dir).join("indonesian_onts.toml");
            if let Ok(content) = std::fs::read_to_string(&p) {
                if let Ok(parsed) = toml::from_str::<ProfileFile>(&content) {
                    profiles = parsed.profiles;
                }
            }
        }
        if profiles.is_empty() {
            let parsed: ProfileFile =
                toml::from_str(EMBEDDED_PROFILES).expect("Embedded indonesian_onts.toml invalid");
            profiles = parsed.profiles;
        }
        Self { profiles }
    }

    /// Match the best vendor profile using OUI, Manufacturer, and ModelName/ProductClass
    pub fn detect_profile(&self, oui: &str, manufacturer: &str, model: &str) -> &VendorProfile {
        let oui_up = oui.trim().to_uppercase();
        let man_up = manufacturer.trim().to_uppercase();
        let mod_up = model.trim().to_uppercase();

        // 1. Exact OUI match
        for p in &self.profiles {
            if p.match_ouis.iter().any(|o| o.to_uppercase() == oui_up && !oui_up.is_empty()) {
                return p;
            }
        }
        // 2. Manufacturer substring match
        for p in &self.profiles {
            if p.match_manufacturers
                .iter()
                .any(|m| !m.is_empty() && man_up.contains(&m.to_uppercase()))
            {
                return p;
            }
        }
        // 3. Model substring match
        for p in &self.profiles {
            if p.match_models
                .iter()
                .any(|m| !m.is_empty() && mod_up.contains(&m.to_uppercase()))
            {
                return p;
            }
        }
        // 4. Fallback to generic
        self.profiles
            .iter()
            .find(|p| p.id == "generic")
            .unwrap_or(&self.profiles[0])
    }

    /// Build TR-069 partial subtree paths (trailing '.') so CPE returns all supported vendor params without 9005 Faults
    pub fn refresh_subtrees_for(&self, data_model: &str) -> Vec<String> {
        if data_model == "TR-181" {
            vec![
                "Device.DeviceInfo.".to_string(),
                "Device.ManagementServer.".to_string(),
                "Device.Optical.".to_string(),
                "Device.WiFi.".to_string(),
                "Device.PPP.".to_string(),
                "Device.IP.".to_string(),
            ]
        } else {
            vec![
                "InternetGatewayDevice.DeviceInfo.".to_string(),
                "InternetGatewayDevice.ManagementServer.".to_string(),
                "InternetGatewayDevice.WANDevice.1.".to_string(),
                "InternetGatewayDevice.LANDevice.1.WLANConfiguration.".to_string(),
                "InternetGatewayDevice.LANDevice.1.LANHostConfigManagement.".to_string(),
                "InternetGatewayDevice.LANDevice.1.LANEthernetInterfaceConfig.".to_string(),
                "InternetGatewayDevice.LANDevice.1.Hosts.".to_string(),
                "InternetGatewayDevice.UserInterface.".to_string(),
            ]
        }
    }

    /// Normalize raw TR-069 parameters into unified telemetry fields
    pub fn extract_telemetry(
        &self,
        oui: &str,
        manufacturer: &str,
        model: &str,
        params: &HashMap<String, String>,
    ) -> NormalizedTelemetry {
        let profile = self.detect_profile(oui, manufacturer, model);
        let generic = self
            .profiles
            .iter()
            .find(|p| p.id == "generic")
            .unwrap_or(profile);

        let find_val = |primary: &[String], fallback: &[String], suffix: &str| -> Option<String> {
            for p in primary.iter().chain(fallback.iter()) {
                if let Some(v) = params.get(p) {
                    if !v.trim().is_empty() {
                        return Some(v.trim().to_string());
                    }
                }
            }
            // Wildcard suffix scan (e.g. WANConnectionDevice.2.WANPPPConnection.1.Username)
            if !suffix.is_empty() {
                for (k, v) in params {
                    if k.ends_with(suffix) && !v.trim().is_empty() {
                        return Some(v.trim().to_string());
                    }
                }
            }
            None
        };

        let rx_power = find_val(&profile.rx_power_paths, &generic.rx_power_paths, ".RXPower")
            .or_else(|| find_val(&[], &[], ".OpticalPower"))
            .or_else(|| find_val(&[], &[], ".RxPower"))
            .and_then(|v| normalize_rx_power(&v));
        let tx_power = find_val(&profile.tx_power_paths, &generic.tx_power_paths, ".TXPower")
            .or_else(|| find_val(&[], &[], ".TxPower"))
            .and_then(|v| normalize_tx_power(&v));
        let temperature = find_val(
            &profile.temperature_paths,
            &generic.temperature_paths,
            ".TransceiverTemperature",
        )
        .or_else(|| find_val(&[], &[], ".Temperature"))
        .and_then(|v| normalize_temperature(&v));

        let pon_mode = find_val(&profile.pon_mode_paths, &generic.pon_mode_paths, ".WANAccessType")
            .or_else(|| find_val(&[], &[], ".X_HW_UpPortMode"))
            .unwrap_or_default();
        let wlan_ssid = find_val(&profile.wlan_ssid_paths, &generic.wlan_ssid_paths, ".WLANConfiguration.1.SSID")
            .or_else(|| find_val(&[], &[], ".SSID"))
            .unwrap_or_default();
        let wlan_password = find_val(
            &profile.wlan_password_paths,
            &generic.wlan_password_paths,
            ".KeyPassphrase",
        )
        .or_else(|| find_val(&[], &[], ".PreSharedKey"))
        .unwrap_or_default();
        // Smart Multi-WAN PPPoE extraction: scans ALL WANDevice.*.WANConnectionDevice.*.WANPPPConnection.*
        // (WAN1, WAN2, WAN3, WAN4, etc.) and picks the active INTERNET PPPoE slot (never ManagementServer.Username)
        let mut wan_slots: HashMap<String, HashMap<String, String>> = HashMap::new();
        for (k, v) in params {
            if let Some(idx) = k.find(".WANPPPConnection.") {
                let after = &k[idx + ".WANPPPConnection.".len()..];
                if let Some((inst, leaf)) = after.split_once('.') {
                    let base = format!("{}.WANPPPConnection.{}", &k[..idx], inst);
                    wan_slots
                        .entry(base)
                        .or_default()
                        .insert(leaf.to_string(), v.trim().to_string());
                }
            }
        }

        let mut best_wan: Option<(i32, String, &HashMap<String, String>)> = None;
        for (base, leaves) in &wan_slots {
            let user = leaves.get("Username").map(|s| s.as_str()).unwrap_or("");
            if user.is_empty() {
                continue;
            }
            let mut score = 10i32;
            let status = leaves.get("ConnectionStatus").map(|s| s.as_str()).unwrap_or("");
            if status.eq_ignore_ascii_case("Connected") {
                score += 50;
            }
            let enable = leaves.get("Enable").map(|s| s.as_str()).unwrap_or("");
            if enable == "1" || enable.eq_ignore_ascii_case("true") {
                score += 20;
            }
            let svc = leaves
                .iter()
                .find(|(lk, _)| lk.to_lowercase().contains("servicelist") || *lk == "Name")
                .map(|(_, lv)| lv.to_uppercase())
                .unwrap_or_default();
            if svc.contains("INTERNET") {
                score += 30;
            } else if svc == "TR069" {
                score -= 25;
            }
            if let Some(ip) = leaves.get("ExternalIPAddress") {
                if !ip.is_empty() && ip != "0.0.0.0" {
                    score += 15;
                }
            }
            if best_wan
                .as_ref()
                .map(|(bs, bbase, _)| score > *bs || (score == *bs && base < bbase))
                .unwrap_or(true)
            {
                best_wan = Some((score, base.clone(), leaves));
            }
        }

        let (pppoe_username, pppoe_ip, vlan_id, wan_mac) = if let Some((_, _, leaves)) = best_wan {
            let u = leaves.get("Username").cloned().unwrap_or_default();
            let ip = leaves
                .get("ExternalIPAddress")
                .filter(|s| !s.is_empty() && *s != "0.0.0.0")
                .cloned()
                .or_else(|| find_val(&profile.pppoe_ip_paths, &generic.pppoe_ip_paths, ".ExternalIPAddress"))
                .unwrap_or_default();
            let vlan = ["X_CMCC_VLANIDMark", "X_ZTE-COM_VLANID", "X_ZTE-COM_VlanID", "X_HW_VLAN", "X_FH_VLAN", "X_CT-COM_VlanID", "X_ALU_COM_VlanID", "VLANID"]
                .iter()
                .find_map(|k| leaves.get(*k).filter(|v| !v.is_empty() && *v != "-1").cloned())
                .or_else(|| find_val(&profile.vlan_paths, &generic.vlan_paths, "VLANIDMark"))
                .or_else(|| find_val(&[], &[], "VlanID"))
                .or_else(|| find_val(&[], &[], "X_HW_VLAN"))
                .unwrap_or_default();
            let mac = leaves
                .get("MACAddress")
                .filter(|s| !s.is_empty())
                .cloned()
                .or_else(|| {
                    params
                        .iter()
                        .find(|(k, v)| k.ends_with(".MACAddress") && !v.trim().is_empty())
                        .map(|(_, v)| v.trim().to_string())
                })
                .unwrap_or_default();
            (u, ip, vlan, mac)
        } else {
            let u = find_val(&profile.pppoe_user_paths, &generic.pppoe_user_paths, "PPP.Interface.1.Username")
                .unwrap_or_default();
            let ip = find_val(&profile.pppoe_ip_paths, &generic.pppoe_ip_paths, ".ExternalIPAddress")
                .unwrap_or_default();
            let vlan = find_val(&profile.vlan_paths, &generic.vlan_paths, "VLANIDMark")
                .or_else(|| find_val(&[], &[], "VlanID"))
                .or_else(|| find_val(&[], &[], "X_HW_VLAN"))
                .or_else(|| find_val(&[], &[], ".VLANID"))
                .unwrap_or_default();
            let mac = params
                .iter()
                .find(|(k, v)| k.ends_with(".MACAddress") && !v.trim().is_empty())
                .map(|(_, v)| v.trim().to_string())
                .unwrap_or_default();
            (u, ip, vlan, mac)
        };
        let mut active_devices = find_val(
            &profile.active_devices_paths,
            &generic.active_devices_paths,
            ".TotalAssociations",
        )
        .and_then(|v| v.parse::<i64>().ok())
        .unwrap_or(0);
        if active_devices == 0 {
            let mut macs = std::collections::HashSet::new();
            for (k, v) in params {
                if k.contains(".AssociatedDevice.") && k.ends_with("MACAddress") && !v.trim().is_empty() {
                    macs.insert(v.trim().to_uppercase());
                }
            }
            if !macs.is_empty() {
                active_devices = macs.len() as i64;
            }
        }
        let uptime_seconds = find_val(&profile.uptime_paths, &generic.uptime_paths, ".UpTime")
            .and_then(|v| v.parse::<i64>().ok())
            .unwrap_or(0);

        NormalizedTelemetry {
            vendor_profile: profile.id.clone(),
            rx_power,
            tx_power,
            temperature,
            pon_mode,
            pon_mac: wan_mac.clone(),
            wlan_ssid,
            wlan_password,
            pppoe_username,
            pppoe_ip,
            wan_mac,
            vlan_id,
            active_devices,
            uptime_seconds,
        }
    }
}

/// Normalize optical RX/TX power across ZTE, Huawei, FiberHome, Nokia, CIOT, ZICG, RTEG units into dBm
pub fn normalize_rx_power(raw: &str) -> Option<f64> {
    let cleaned = raw.trim().trim_end_matches("dBm").trim();
    let val: f64 = cleaned.parse().ok()?;
    if val == 0.0 || val.is_nan() {
        return None;
    }
    let dbm = if val < 0.0 && val > -50.0 {
        val
    } else if val <= -50.0 {
        val / 100.0
    } else {
        // Positive raw optical power in 0.1 uW (SFF-8472, e.g., 70 -> -21.55 dBm, 374 -> -14.27 dBm)
        30.0 + (val * 1e-7).log10() * 10.0
    };
    if dbm <= -50.0 || dbm > 15.0 || dbm.is_nan() {
        return None;
    }
    Some((dbm * 100.0).round() / 100.0)
}

/// Normalize optical TX power into dBm. Unlike RX power, TX is already reported in dBm
/// (typically 0..+7 dBm for GPON ONUs) and must not be decoded as raw SFF-8472 RX power.
pub fn normalize_tx_power(raw: &str) -> Option<f64> {
    let cleaned = raw.trim().trim_end_matches("dBm").trim();
    let val: f64 = cleaned.parse().ok()?;
    if !val.is_finite() || val == 0.0 || val < -15.0 || val > 15.0 {
        return None;
    }
    Some((val * 100.0).round() / 100.0)
}

/// Normalize transceiver temperature (handles direct °C, raw 1/256 °C, and linear sensor values)
pub fn normalize_temperature(raw: &str) -> Option<f64> {
    let cleaned = raw.trim().trim_end_matches('C').trim_end_matches('°').trim();
    let val: f64 = cleaned.parse().ok()?;
    if val <= 0.0 || val.is_nan() {
        return None;
    }
    let c = if val < 150.0 {
        val
    } else {
        let mut t = val / 256.0;
        if t > 100.0 || t < 10.0 {
            t = (val * 0.0038) + 1.5;
        }
        t
    };
    if c <= 0.0 || c > 120.0 {
        return None;
    }
    Some((c * 10.0).round() / 10.0)
}
