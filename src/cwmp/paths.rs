//! TR-098 (InternetGatewayDevice) -> TR-181 (Device) parameter path translation.
//!
//! Many ACS workflows (quick WiFi, WAN setup, bulk provisioning) build paths
//! using TR-098 names. TR-181 devices reject those with 9005. The resolver is
//! applied before a CWMP task is dispatched so commands and refreshes target
//! the namespace the device actually implements.

/// Translate a parameter path or subtree for the device data model.
pub fn resolve_path_for_model(data_model: &str, path: &str) -> String {
    let p = path.trim();
    if p.is_empty() {
        return path.to_string();
    }
    if data_model.eq_ignore_ascii_case("TR-181") && p.starts_with("InternetGatewayDevice.") {
        tr098_to_tr181(p)
    } else if data_model.eq_ignore_ascii_case("TR-098") && p.starts_with("Device.") {
        tr181_to_tr098_best_effort(p)
    } else {
        path.to_string()
    }
}

fn split_instance<'a>(rest: &'a str) -> Option<(&'a str, &'a str)> {
    let (idx, leaf) = rest.split_once('.')?;
    if idx.chars().all(|c| c.is_ascii_digit()) && !idx.is_empty() {
        Some((idx, leaf))
    } else {
        None
    }
}

fn tr098_to_tr181(path: &str) -> String {
    if path == "InternetGatewayDevice." {
        return "Device.".to_string();
    }

    const SIMPLE_PREFIXES: &[(&str, &str)] = &[
        ("InternetGatewayDevice.DeviceInfo.", "Device.DeviceInfo."),
        (
            "InternetGatewayDevice.ManagementServer.",
            "Device.ManagementServer.",
        ),
        ("InternetGatewayDevice.Time.", "Device.Time."),
        (
            "InternetGatewayDevice.IPPingDiagnostics.",
            "Device.IP.Diagnostics.IPPing.",
        ),
        (
            "InternetGatewayDevice.X_TDTC_UserInterface.",
            "Device.UserInterface.X_TDTC_UserInterface.",
        ),
        ("InternetGatewayDevice.UserInterface.", "Device.UserInterface."),
        (
            "InternetGatewayDevice.LANDevice.1.Hosts.",
            "Device.Hosts.",
        ),
        (
            "InternetGatewayDevice.LANDevice.1.LANHostConfigManagement.",
            "Device.DHCPv4.Server.Pool.",
        ),
        (
            "InternetGatewayDevice.LANDevice.1.LANEthernetInterfaceConfig.",
            "Device.Ethernet.Interface.",
        ),
    ];
    for (from, to) in SIMPLE_PREFIXES {
        if let Some(rest) = path.strip_prefix(from) {
            return format!("{}{}", to, rest);
        }
    }

    if let Some(rest) =
        path.strip_prefix("InternetGatewayDevice.LANDevice.1.WLANConfiguration.")
    {
        return map_wlan_to_tr181(rest);
    }

    if let Some(rest) = path.strip_prefix("InternetGatewayDevice.WANDevice.") {
        return map_wan_to_tr181(rest);
    }

    if let Some(rest) = path.strip_prefix("InternetGatewayDevice.") {
        return format!("Device.{}", rest);
    }
    path.to_string()
}

fn map_wlan_to_tr181(rest: &str) -> String {
    if rest.is_empty() {
        return "Device.WiFi.".to_string();
    }
    let Some((idx, leaf)) = split_instance(rest) else {
        return format!("Device.WiFi.{}", rest);
    };
    if leaf.is_empty() {
        // A per-instance subtree on TR-098 (WLANConfiguration.1.) maps to the
        // whole WiFi tree; TR-181 splits SSID/AccessPoint/Radio objects.
        return "Device.WiFi.".to_string();
    }

    if let Some(assoc) = leaf.strip_prefix("AssociatedDevice.") {
        let mapped = map_associated_leaf(assoc);
        return format!(
            "Device.WiFi.AccessPoint.{}.AssociatedDevice.{}",
            idx, mapped
        );
    }
    if leaf == "AssociatedDevice." {
        return format!("Device.WiFi.AccessPoint.{}.AssociatedDevice.", idx);
    }
    if leaf == "TotalAssociations" {
        return format!(
            "Device.WiFi.AccessPoint.{}.AssociatedDeviceNumberOfEntries",
            idx
        );
    }
    if leaf == "SSID" || leaf == "Enable" || leaf == "Status" || leaf == "Name" {
        return format!("Device.WiFi.SSID.{}.{}", idx, leaf);
    }
    if leaf.starts_with("PreSharedKey.") || leaf.starts_with("KeyPassphrase") {
        return format!(
            "Device.WiFi.AccessPoint.{}.Security.KeyPassphrase",
            idx
        );
    }
    if leaf.starts_with("BeaconType")
        || leaf.starts_with("WPA")
        || leaf.starts_with("IEEE")
        || leaf.starts_with("Rekeying")
        || leaf.starts_with("Radius")
        || leaf.starts_with("MFP")
        || leaf.starts_with("SAE")
    {
        return format!("Device.WiFi.AccessPoint.{}.Security.{}", idx, leaf);
    }
    format!("Device.WiFi.SSID.{}.{}", idx, leaf)
}

fn map_associated_leaf(rest: &str) -> String {
    // TR-098: AssociatedDevice.48.AssociatedDeviceMACAddress
    // TR-181: AssociatedDevice.48.MACAddress
    let Some((inst, field)) = rest.split_once('.') else {
        return rest.to_string();
    };
    let mapped = match field {
        "AssociatedDeviceMACAddress" => "MACAddress",
        "AssociatedDeviceIPAddress" => "IPAddress",
        "AssociatedDeviceAuthenticationState" => "AuthenticationState",
        other => other,
    };
    format!("{}.{}", inst, mapped)
}

fn map_wan_to_tr181(rest: &str) -> String {
    let full = format!("InternetGatewayDevice.WANDevice.{}", rest);
    if let Some(pos) = full.find(".WANPPPConnection.") {
        let after = &full[pos + ".WANPPPConnection.".len()..];
        if let Some((k, leaf)) = split_instance(after) {
            return format!("Device.PPP.Interface.{}.{}", k, leaf);
        }
        return format!("Device.PPP.Interface.{}", after);
    }
    if let Some(pos) = full.find(".WANIPConnection.") {
        let after = &full[pos + ".WANIPConnection.".len()..];
        if let Some((k, leaf)) = split_instance(after) {
            return format!("Device.IP.Interface.{}.{}", k, leaf);
        }
        return format!("Device.IP.Interface.{}", after);
    }
    format!("Device.WANDevice.{}", rest)
}

fn tr181_to_tr098_best_effort(path: &str) -> String {
    if path == "Device." {
        return "InternetGatewayDevice.".to_string();
    }
    const SIMPLE_PREFIXES: &[(&str, &str)] = &[
        ("Device.DeviceInfo.", "InternetGatewayDevice.DeviceInfo."),
        (
            "Device.ManagementServer.",
            "InternetGatewayDevice.ManagementServer.",
        ),
        ("Device.Time.", "InternetGatewayDevice.Time."),
        (
            "Device.IP.Diagnostics.IPPing.",
            "InternetGatewayDevice.IPPingDiagnostics.",
        ),
        ("Device.Hosts.", "InternetGatewayDevice.LANDevice.1.Hosts."),
        (
            "Device.DHCPv4.Server.Pool.",
            "InternetGatewayDevice.LANDevice.1.LANHostConfigManagement.",
        ),
        (
            "Device.Ethernet.Interface.",
            "InternetGatewayDevice.LANDevice.1.LANEthernetInterfaceConfig.",
        ),
        ("Device.UserInterface.", "InternetGatewayDevice.UserInterface."),
    ];
    for (from, to) in SIMPLE_PREFIXES {
        if let Some(rest) = path.strip_prefix(from) {
            return format!("{}{}", to, rest);
        }
    }
    if let Some(rest) = path.strip_prefix("Device.PPP.Interface.") {
        if let Some((idx, leaf)) = split_instance(rest) {
            return format!(
                "InternetGatewayDevice.WANDevice.1.WANConnectionDevice.1.WANPPPConnection.{}.{}",
                idx, leaf
            );
        }
    }
    if let Some(rest) = path.strip_prefix("Device.IP.Interface.") {
        if let Some((idx, leaf)) = split_instance(rest) {
            return format!(
                "InternetGatewayDevice.WANDevice.1.WANConnectionDevice.1.WANIPConnection.{}.{}",
                idx, leaf
            );
        }
    }
    path.to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn translates_common_tr098_paths_for_tr181() {
        assert_eq!(
            resolve_path_for_model("TR-181", "InternetGatewayDevice.DeviceInfo.SoftwareVersion"),
            "Device.DeviceInfo.SoftwareVersion"
        );
        assert_eq!(
            resolve_path_for_model("TR-181", "InternetGatewayDevice.ManagementServer."),
            "Device.ManagementServer."
        );
        assert_eq!(
            resolve_path_for_model("TR-181", "InternetGatewayDevice.IPPingDiagnostics."),
            "Device.IP.Diagnostics.IPPing."
        );
        assert_eq!(
            resolve_path_for_model("TR-098", "InternetGatewayDevice.DeviceInfo."),
            "InternetGatewayDevice.DeviceInfo."
        );
    }

    #[test]
    fn translates_wlan_and_wan_paths() {
        assert_eq!(
            resolve_path_for_model(
                "TR-181",
                "InternetGatewayDevice.LANDevice.1.WLANConfiguration.1.SSID"
            ),
            "Device.WiFi.SSID.1.SSID"
        );
        assert_eq!(
            resolve_path_for_model(
                "TR-181",
                "InternetGatewayDevice.LANDevice.1.WLANConfiguration.1.PreSharedKey.1.KeyPassphrase"
            ),
            "Device.WiFi.AccessPoint.1.Security.KeyPassphrase"
        );
        assert_eq!(
            resolve_path_for_model(
                "TR-181",
                "InternetGatewayDevice.LANDevice.1.WLANConfiguration.1.AssociatedDevice.3.AssociatedDeviceMACAddress"
            ),
            "Device.WiFi.AccessPoint.1.AssociatedDevice.3.MACAddress"
        );
        assert_eq!(
            resolve_path_for_model(
                "TR-181",
                "InternetGatewayDevice.WANDevice.1.WANConnectionDevice.1.WANPPPConnection.2.Username"
            ),
            "Device.PPP.Interface.2.Username"
        );
        assert_eq!(
            resolve_path_for_model(
                "TR-181",
                "InternetGatewayDevice.LANDevice.1.WLANConfiguration."
            ),
            "Device.WiFi."
        );
    }

    #[test]
    fn leaves_vendor_specific_paths_untouched() {
        assert_eq!(
            resolve_path_for_model(
                "TR-098",
                "InternetGatewayDevice.X_FH_Account.X_FH_WebUserInfo.WebSuperUsername"
            ),
            "InternetGatewayDevice.X_FH_Account.X_FH_WebUserInfo.WebSuperUsername"
        );
    }
}
