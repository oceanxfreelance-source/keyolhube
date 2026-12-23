import "server-only";
import QRCode from "qrcode";

export const qrSvg = (text: string) => QRCode.toString(text, { type: "svg", errorCorrectionLevel: "M", margin: 1, color: { dark: "#0b1b2e", light: "#ffffff" } });
