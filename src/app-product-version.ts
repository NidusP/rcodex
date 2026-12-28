import { getVersion } from "@tauri-apps/api/app";
import { desktopChrome } from "./components/title-bar";
import packageJson from "../package.json";

/** 与根 `package.json` 及四个发版版本文件一致的产品版本。 */
export const BUNDLED_PRODUCT_VERSION = packageJson.version;

/**
 * 读取当前 R Codex 产品版本。
 * 桌面 Tauri 运行时通过 `getVersion()`；浏览器夹具与无 Tauri 预览回退到 package.json 版本。
 */
export async function getAppProductVersion(): Promise<string> {
  if (desktopChrome() === "web") {
    return BUNDLED_PRODUCT_VERSION;
  }
  try {
    const version = (await getVersion()).trim();
    if (version) return version;
  } catch {
    // mockIPC 未实现 getVersion 或其他运行时错误时回退。
  }
  return BUNDLED_PRODUCT_VERSION;
}
