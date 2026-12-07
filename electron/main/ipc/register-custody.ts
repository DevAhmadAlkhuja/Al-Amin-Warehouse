import { ipcMain, type IpcMainInvokeEvent } from 'electron';
import type { Database } from 'better-sqlite3';
import {
  custodyChannels, parseAuditRequest, parseCheckout, parseCustodySearch, parseLoanRequest, parseReturn,
} from '../../../shared/custody';
import { checkoutAsset, listAudit, listAvailableAssets, listLoans, returnAsset } from '../custody';

export function registerCustody(db: Database, checkSender: (event: IpcMainInvokeEvent) => void): void {
  ipcMain.handle(custodyChannels.available, (event, raw: unknown) => {
    checkSender(event);
    return listAvailableAssets(db, parseCustodySearch(raw));
  });
  ipcMain.handle(custodyChannels.list, (event, raw: unknown) => {
    checkSender(event);
    return listLoans(db, parseLoanRequest(raw));
  });
  ipcMain.handle(custodyChannels.checkout, (event, raw: unknown) => {
    checkSender(event);
    return checkoutAsset(db, parseCheckout(raw));
  });
  ipcMain.handle(custodyChannels.return, (event, raw: unknown) => {
    checkSender(event);
    return returnAsset(db, parseReturn(raw));
  });
  ipcMain.handle(custodyChannels.audit, (event, raw: unknown) => {
    checkSender(event);
    return listAudit(db, parseAuditRequest(raw));
  });
}
