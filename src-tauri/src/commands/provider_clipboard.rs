//! 用户主动复制渠道地址或密钥时，只向本机剪贴板写入文本。

#[cfg(target_os = "macos")]
use objc2_app_kit::{NSPasteboard, NSPasteboardContentsOptions, NSPasteboardTypeString};

#[cfg(target_os = "macos")]
pub(super) fn write_text(text: &str) -> bool {
    write_to_pasteboard(&NSPasteboard::generalPasteboard(), text)
}

#[cfg(target_os = "macos")]
fn write_to_pasteboard(board: &NSPasteboard, text: &str) -> bool {
    let value = objc2_foundation::NSString::from_str(text);
    board.prepareForNewContentsWithOptions(NSPasteboardContentsOptions::CurrentHostOnly);
    // SAFETY: AppKit exports this immutable string constant on all supported macOS versions.
    board.setString_forType(&value, unsafe { NSPasteboardTypeString })
}

#[cfg(windows)]
pub(super) fn write_text(text: &str) -> bool {
    write_to_clipboard(text).unwrap_or(false)
}

#[cfg(windows)]
fn write_to_clipboard(text: &str) -> windows::core::Result<bool> {
    use windows::ApplicationModel::DataTransfer::{
        Clipboard, ClipboardContentOptions, DataPackage,
    };

    let content = DataPackage::new()?;
    content.SetText(&windows::core::HSTRING::from(text))?;
    let options = ClipboardContentOptions::new()?;
    options.SetIsAllowedInHistory(false)?;
    options.SetIsRoamable(false)?;
    if !Clipboard::SetContentWithOptions(&content, &options)? {
        return Ok(false);
    }
    Clipboard::Flush()?;
    Ok(true)
}

#[cfg(not(any(target_os = "macos", windows)))]
pub(super) fn write_text(_text: &str) -> bool {
    false
}

#[cfg(all(test, target_os = "macos"))]
#[test]
fn writes_plain_text_to_a_private_pasteboard() {
    let board = NSPasteboard::pasteboardWithUniqueName();
    assert!(write_to_pasteboard(&board, "fixture-key"));
    let text = board.stringForType(unsafe { NSPasteboardTypeString });
    board.clearContents();
    assert_eq!(text.unwrap().to_string(), "fixture-key");
}
