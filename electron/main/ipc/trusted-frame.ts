interface FrameIdentity {
  windowMatches: boolean;
  mainFrame: boolean;
  url: string;
}

export function isTrustedFrame(frame: FrameIdentity, expectedUrl: string): boolean {
  return frame.windowMatches && frame.mainFrame && frame.url === expectedUrl;
}
