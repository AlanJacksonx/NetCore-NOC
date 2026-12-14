from __future__ import annotations

import re

# Dicionário embutido de prefixos OUI (primeiros 3 octetos em formato XX:XX:XX)
OUI_PREFIXES: dict[str, str] = {
    # MikroTik
    "00:0C:42": "MikroTik",
    "08:55:31": "MikroTik",
    "18:FD:74": "MikroTik",
    "2C:C8:1B": "MikroTik",
    "48:8F:5A": "MikroTik",
    "48:A9:8A": "MikroTik",
    "4C:5E:0C": "MikroTik",
    "64:D1:54": "MikroTik",
    "6C:3B:6B": "MikroTik",
    "74:4D:28": "MikroTik",
    "78:9A:18": "MikroTik",
    "B8:69:F4": "MikroTik",
    "C4:AD:34": "MikroTik",
    "CC:2D:E0": "MikroTik",
    "D4:01:C3": "MikroTik",
    "D4:CA:6D": "MikroTik",
    "DC:2C:6E": "MikroTik",
    "E4:8D:8C": "MikroTik",
    # Ubiquiti
    "00:15:6D": "Ubiquiti",
    "00:27:22": "Ubiquiti",
    "04:18:D6": "Ubiquiti",
    "18:E8:29": "Ubiquiti",
    "24:5A:4C": "Ubiquiti",
    "24:A4:3C": "Ubiquiti",
    "44:D9:E7": "Ubiquiti",
    "68:72:51": "Ubiquiti",
    "74:83:C2": "Ubiquiti",
    "78:45:58": "Ubiquiti",
    "78:8A:20": "Ubiquiti",
    "80:2A:A8": "Ubiquiti",
    "B4:FB:E4": "Ubiquiti",
    "DC:9F:DB": "Ubiquiti",
    "E0:63:DA": "Ubiquiti",
    "F0:9F:C2": "Ubiquiti",
    "FC:EC:DA": "Ubiquiti",
    # TP-Link
    "00:27:19": "TP-Link",
    "14:CC:20": "TP-Link",
    "18:A6:F7": "TP-Link",
    "1C:3B:F3": "TP-Link",
    "30:B5:C2": "TP-Link",
    "50:C7:BF": "TP-Link",
    "54:AF:97": "TP-Link",
    "60:E3:27": "TP-Link",
    "64:70:02": "TP-Link",
    "70:4F:57": "TP-Link",
    "98:DA:C4": "TP-Link",
    "A0:F3:C1": "TP-Link",
    "AC:84:C6": "TP-Link",
    "B0:4E:26": "TP-Link",
    "B0:95:75": "TP-Link",
    "C0:25:E9": "TP-Link",
    "C4:6E:1F": "TP-Link",
    "D8:07:B6": "TP-Link",
    "E8:94:F6": "TP-Link",
    "EC:08:6B": "TP-Link",
    "F4:F2:6D": "TP-Link",
    # Intelbras
    "00:1A:3F": "Intelbras",
    "08:10:79": "Intelbras",
    "14:91:82": "Intelbras",
    "2C:26:17": "Intelbras",
    "38:94:ED": "Intelbras",
    "48:02:2A": "Intelbras",
    "7C:B5:9B": "Intelbras",
    "A4:2B:B0": "Intelbras",
    "C0:4A:00": "Intelbras",
    "CC:7B:5C": "Intelbras",
    "D4:6E:0E": "Intelbras",
    "E0:05:C5": "Intelbras",
    # Huawei
    "00:18:82": "Huawei",
    "00:25:9E": "Huawei",
    "00:46:4B": "Huawei",
    "00:E0:FC": "Huawei",
    "04:C0:6F": "Huawei",
    "10:47:80": "Huawei",
    "20:0B:C7": "Huawei",
    "28:31:52": "Huawei",
    "34:6B:D3": "Huawei",
    "48:46:FB": "Huawei",
    "54:89:98": "Huawei",
    "70:72:3C": "Huawei",
    "88:E3:AB": "Huawei",
    "AC:E2:15": "Huawei",
    "C8:D1:5E": "Huawei",
    "E0:24:7F": "Huawei",
    "F4:DC:F9": "Huawei",
    # Cisco
    "00:00:0C": "Cisco",
    "00:01:42": "Cisco",
    "00:0C:29": "VMware",
    "00:1B:D5": "Cisco",
    "00:26:0B": "Cisco",
    "00:40:96": "Cisco",
    "00:50:56": "VMware",
    "04:DA:D2": "Cisco",
    "18:8B:9D": "Cisco",
    "3C:CE:73": "Cisco",
    "58:97:1E": "Cisco",
    "68:BD:AB": "Cisco",
    "70:CA:9B": "Cisco",
    "84:B8:02": "Cisco",
    "B0:AA:77": "Cisco",
    "C4:71:FE": "Cisco",
    "F4:CF:E2": "Cisco",
    # Apple
    "00:03:93": "Apple",
    "00:16:CB": "Apple",
    "00:1C:B3": "Apple",
    "00:23:DF": "Apple",
    "04:0C:CE": "Apple",
    "14:10:9F": "Apple",
    "28:CF:DA": "Apple",
    "3C:15:C2": "Apple",
    "40:33:1A": "Apple",
    "5C:F9:38": "Apple",
    "70:56:81": "Apple",
    "88:63:DF": "Apple",
    "98:01:A7": "Apple",
    "A4:5E:60": "Apple",
    "AC:BC:32": "Apple",
    "B8:E8:56": "Apple",
    "C8:2A:14": "Apple",
    "D0:25:98": "Apple",
    "DC:2B:2A": "Apple",
    "F0:18:98": "Apple",
    "F4:5C:89": "Apple",
    # Samsung
    "00:12:FB": "Samsung",
    "00:16:32": "Samsung",
    "00:21:19": "Samsung",
    "08:08:C2": "Samsung",
    "10:1D:C0": "Samsung",
    "24:4B:81": "Samsung",
    "34:23:BA": "Samsung",
    "40:0E:85": "Samsung",
    "50:01:BB": "Samsung",
    "60:AF:6D": "Samsung",
    "78:47:1D": "Samsung",
    "8C:77:12": "Samsung",
    "A0:82:1F": "Samsung",
    "BC:14:85": "Samsung",
    "CC:07:AB": "Samsung",
    "D0:22:BE": "Samsung",
    "E4:92:FB": "Samsung",
    "F4:42:8F": "Samsung",
    # Dell
    "00:06:5B": "Dell",
    "00:14:22": "Dell",
    "00:1E:4F": "Dell",
    "14:FE:B5": "Dell",
    "18:03:73": "Dell",
    "24:B6:FD": "Dell",
    "34:17:EB": "Dell",
    "44:A8:42": "Dell",
    "54:9F:35": "Dell",
    "74:86:7A": "Dell",
    "84:7B:EB": "Dell",
    "98:90:96": "Dell",
    "B0:83:FE": "Dell",
    "D4:BE:D9": "Dell",
    "F8:BC:12": "Dell",
    # Realtek
    "00:E0:4C": "Realtek",
    "00:13:EF": "Realtek",
    "10:7B:44": "Realtek",
    "48:5B:39": "Realtek",
    "52:54:00": "QEMU / Virtual",
    "74:DA:38": "Realtek / Edimax",
    "80:1F:02": "Realtek",
    # Raspberry Pi
    "28:CD:C1": "Raspberry Pi",
    "2C:CF:67": "Raspberry Pi",
    "B8:27:EB": "Raspberry Pi",
    "D8:3A:DD": "Raspberry Pi",
    "DC:A6:32": "Raspberry Pi",
    "E4:5F:01": "Raspberry Pi",
    # Sony
    "00:01:4A": "Sony",
    "00:13:A9": "Sony",
    "00:1D:BA": "Sony",
    "04:5D:4B": "Sony",
    "28:0D:FC": "Sony Interactive (PlayStation)",
    "70:9E:29": "Sony Interactive (PlayStation)",
    "A8:E3:EE": "Sony",
    "BC:60:A7": "Sony Interactive (PlayStation)",
    "F8:46:1C": "Sony",
    # Intel
    "00:1B:21": "Intel",
    "00:1E:64": "Intel",
    "00:21:6A": "Intel",
    "34:02:86": "Intel",
    "3C:A9:F4": "Intel",
    "48:51:B7": "Intel",
    "68:05:CA": "Intel",
    "7C:B0:C2": "Intel",
    "80:86:F2": "Intel",
    "9C:B6:D0": "Intel",
    "A0:36:9F": "Intel",
    "B4:B6:76": "Intel",
    "D8:FC:93": "Intel",
    "F4:8C:50": "Intel",
    # Outros comuns (Asus, HP, Lenovo, Xiaomi, D-Link, ZTE, FiberHome, Microsoft)
    "00:15:5D": "Microsoft Hyper-V",
    "08:00:27": "Oracle VirtualBox",
    "04:D4:C4": "ASUS",
    "1C:87:2C": "ASUS",
    "2C:56:DC": "ASUS",
    "38:D5:47": "ASUS",
    "60:45:CB": "ASUS",
    "00:1E:0B": "HP",
    "3C:D9:2B": "HP",
    "70:5A:0F": "HP",
    "94:57:A5": "HP",
    "00:21:CC": "Lenovo",
    "28:D2:44": "Lenovo",
    "54:E1:AD": "Lenovo",
    "64:CC:2E": "Xiaomi",
    "78:11:DC": "Xiaomi",
    "F8:A4:5F": "Xiaomi",
    "00:17:9A": "D-Link",
    "1C:7E:E5": "D-Link",
    "C8:BE:19": "D-Link",
    "00:1E:73": "ZTE",
    "2C:95:7F": "ZTE",
    "78:96:82": "ZTE",
    "00:0A:C2": "FiberHome",
    "48:57:02": "Huawei / ONT",
    "00:1B:63": "Apple",
    "30:23:03": "Belkin",
    "44:65:0D": "Amazon",
    "F0:27:2D": "Amazon",
    "3C:5A:B4": "Google",
    "F4:F5:D8": "Google",
}


def normalize_mac(mac: str) -> str:
    cleaned = re.sub(r"[^0-9A-Fa-f]", "", mac or "").upper()
    if len(cleaned) != 12:
        return (mac or "").upper().replace("-", ":")
    return ":".join(cleaned[i : i + 2] for i in range(0, 12, 2))


from app.services.cache import oui_cache


def lookup_mac_vendor(mac: str | None) -> str:
    if not mac:
        return "Desconhecido"
    norm = normalize_mac(mac)
    cached = oui_cache.get(norm)
    if cached is not None:
        return cached
    if len(norm) < 8:
        return "Desconhecido"
    prefix = norm[:8]
    if prefix in OUI_PREFIXES:
        vendor = OUI_PREFIXES[prefix]
        oui_cache.set(norm, vendor)
        return vendor
    # Verifica bit Locally Administered (MAC aleatório de smartphones modernos)
    try:
        first_byte = int(norm[:2], 16)
        if first_byte & 0x02:
            vendor = "MAC Privado / Aleatório (LAA)"
            oui_cache.set(norm, vendor)
            return vendor
    except ValueError:
        pass
    oui_cache.set(norm, "Desconhecido")
    return "Desconhecido"
