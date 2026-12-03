declare module 'qrcode' {
  export interface QRCodeData {
    modules: {
      size: number;
      data: Uint8Array;
      get(row: number, col: number): boolean;
    };
  }
  export interface QRCodeRenderersOptions {
    width?: number;
    margin?: number;
    scale?: number;
    errorCorrectionLevel?: 'L' | 'M' | 'Q' | 'H' | string;
    color?: {
      dark?: string;
      light?: string;
    };
  }
  export function create(text: string, options?: any): QRCodeData;
  export function toCanvas(
    canvasElement: HTMLCanvasElement,
    text: string,
    options?: QRCodeRenderersOptions
  ): Promise<void>;
  export function toDataURL(text: string, options?: QRCodeRenderersOptions): Promise<string>;
  export function toString(text: string, options?: QRCodeRenderersOptions): Promise<string>;
  const QRCode: {
    create(text: string, options?: any): QRCodeData;
    toCanvas(
      canvasElement: HTMLCanvasElement,
      text: string,
      options?: QRCodeRenderersOptions
    ): Promise<void>;
    toDataURL(text: string, options?: QRCodeRenderersOptions): Promise<string>;
    toString(text: string, options?: QRCodeRenderersOptions): Promise<string>;
  };
  export default QRCode;
}
