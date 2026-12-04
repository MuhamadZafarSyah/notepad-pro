use crate::models::{FontStyleInfo, SystemFontFamily};

#[cfg(target_os = "windows")]
mod win_fonts {
    use super::*;
    use std::collections::{BTreeMap, HashSet};
    use windows::core::{BOOL, PCWSTR};
    use windows::Win32::Graphics::DirectWrite::{
        DWriteCreateFactory, IDWriteFactory, IDWriteFontCollection, IDWriteLocalizedStrings,
        DWRITE_FACTORY_TYPE_SHARED, DWRITE_FONT_STYLE_ITALIC, DWRITE_FONT_STYLE_OBLIQUE,
    };

    fn read_localized_string(strings: &IDWriteLocalizedStrings) -> Option<String> {
        unsafe {
            let mut idx: u32 = 0;
            let mut exists = BOOL(0);
            let en_us: Vec<u16> = "en-us\0".encode_utf16().collect();
            let _ = strings.FindLocaleName(PCWSTR(en_us.as_ptr()), &mut idx, &mut exists);
            let target_idx = if exists.as_bool() { idx } else { 0 };

            let len = strings.GetStringLength(target_idx).ok()?;
            let mut buf = vec![0u16; (len as usize) + 1];
            strings.GetString(target_idx, &mut buf).ok()?;
            let trimmed = buf
                .into_iter()
                .take_while(|&c| c != 0)
                .collect::<Vec<u16>>();
            String::from_utf16(&trimmed).ok()
        }
    }

    pub fn enumerate() -> Result<Vec<SystemFontFamily>, String> {
        unsafe {
            let factory: IDWriteFactory = DWriteCreateFactory(DWRITE_FACTORY_TYPE_SHARED)
                .map_err(|e| format!("DWriteCreateFactory failed: {e}"))?;

            let mut collection: Option<IDWriteFontCollection> = None;
            factory
                .GetSystemFontCollection(&mut collection, false)
                .map_err(|e| format!("GetSystemFontCollection failed: {e}"))?;
            let collection = collection.ok_or_else(|| "Empty font collection".to_string())?;

            let family_count = collection.GetFontFamilyCount();
            let mut grouped: BTreeMap<String, Vec<FontStyleInfo>> = BTreeMap::new();

            for i in 0..family_count {
                let Ok(family) = collection.GetFontFamily(i) else {
                    continue;
                };
                let Ok(names) = family.GetFamilyNames() else {
                    continue;
                };
                let Some(family_name) = read_localized_string(&names) else {
                    continue;
                };
                if family_name.trim().is_empty() {
                    continue;
                }

                let mut seen = HashSet::new();
                let mut styles = Vec::new();
                let font_count = family.GetFontCount();

                for j in 0..font_count {
                    let Ok(font) = family.GetFont(j) else {
                        continue;
                    };
                    let face_name = font
                        .GetFaceNames()
                        .ok()
                        .and_then(|s| read_localized_string(&s))
                        .unwrap_or_else(|| "Regular".to_string());

                    let weight = font.GetWeight().0 as i32;
                    let dwrite_style = font.GetStyle();
                    let style_css = if dwrite_style == DWRITE_FONT_STYLE_ITALIC
                        || dwrite_style == DWRITE_FONT_STYLE_OBLIQUE
                    {
                        "italic".to_string()
                    } else {
                        "normal".to_string()
                    };

                    let key = (face_name.clone(), weight, style_css.clone());
                    if seen.insert(key) {
                        styles.push(FontStyleInfo {
                            name: face_name,
                            weight,
                            style: style_css,
                        });
                    }
                }

                if styles.is_empty() {
                    styles.push(FontStyleInfo {
                        name: "Regular".to_string(),
                        weight: 400,
                        style: "normal".to_string(),
                    });
                }

                styles.sort_by(|a, b| {
                    a.weight
                        .cmp(&b.weight)
                        .then_with(|| a.style.cmp(&b.style))
                        .then_with(|| a.name.cmp(&b.name))
                });

                grouped
                    .entry(family_name)
                    .or_default()
                    .extend(styles);
            }

            let mut result: Vec<SystemFontFamily> = grouped
                .into_iter()
                .map(|(family, mut styles)| {
                    let mut dedup = HashSet::new();
                    styles.retain(|s| dedup.insert((s.name.clone(), s.weight, s.style.clone())));
                    SystemFontFamily { family, styles }
                })
                .collect();

            result.sort_by(|a, b| a.family.to_lowercase().cmp(&b.family.to_lowercase()));
            Ok(result)
        }
    }
}

/// Lists all font families and font styles installed on the desktop OS.
#[tauri::command]
pub fn list_system_fonts() -> Result<Vec<SystemFontFamily>, String> {
    #[cfg(target_os = "windows")]
    {
        win_fonts::enumerate()
    }
    #[cfg(not(target_os = "windows"))]
    {
        Ok(vec![
            SystemFontFamily {
                family: "Consolas".to_string(),
                styles: vec![FontStyleInfo {
                    name: "Regular".to_string(),
                    weight: 400,
                    style: "normal".to_string(),
                }],
            },
        ])
    }
}
