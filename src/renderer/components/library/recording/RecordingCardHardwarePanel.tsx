/**
 * 录音卡硬件控制与转存本机面板组件 (RecordingCardHardwarePanel)
 *
 * 完整迁移自 SecondBrainView 录音卡硬件模块：
 * 1. 低功耗蓝牙 (BLE) 扫描与握手，常态维持低功耗连接，展示电量、剩余存储与总容量；
 * 2. 录音卡内音频列表读取 (0x1B 0x00)；
 * 3. 严格基于 cardFileId 唯一识别“已转存本机”与“待转存”；
 * 4. “转存本机”与“全部转存本机”：通过 Wi-Fi TCP 高速下载音频 -> 封装为标准 Ogg Opus -> 保存到本地磁盘并落库 SQLite (只存在本机，零云端)；
 * 5. Wi-Fi AP 自动连接与引导弹窗。
 */

import React, { useEffect, useRef, useState } from 'react';

import type { LocalRecordingItem } from '../../../../shared/recordingCard/localRecording';
import { LocalRecordingStatus } from '../../../../shared/recordingCard/localRecording';
import { copyTextToClipboard } from '../../../services/clipboard';
import { httpClient } from '../../../services/httpClient';
import { i18nService } from '../../../services/i18n';
import { wrapRawOpusToOgg } from '../../../services/oggOpusEncoder';
import * as recordingCardBle from '../../../services/recordingCardBle';
import Modal from '../../common/Modal';
import { formatAudioDuration } from './audioDuration';
import { BluetoothDevicePickerModal, type DiscoveredCardItem } from './BluetoothDevicePickerModal';

interface BleDeviceInfo {
  name: string;
  sn: string;
  battery: number;
  freeKb: number;
  totalKb: number;
  wifiSsid: string;
  wifiPassword?: string;
  wifiApOpened: boolean;
  wifiConnected: boolean;
}

interface BleRecordingFile {
  name: string;
  file: string;
  size: number;
  duration: number;
  createTime?: number;
}

interface RecordingCardHardwarePanelProps {
  localRecordings: LocalRecordingItem[];
  onLocalRecordingsChanged: () => Promise<void>;
  onShowToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

export const RecordingCardHardwarePanel: React.FC<RecordingCardHardwarePanelProps> = ({
  localRecordings,
  onLocalRecordingsChanged,
  onShowToast,
}) => {
  // BLE 设备状态
  const [bleDevice, setBleDevice] = useState<BleDeviceInfo | null>(null);
  const [bleConnecting, setBleConnecting] = useState(false);
  const [bleFiles, setBleFiles] = useState<BleRecordingFile[]>([]);
  const [bleLoadingFiles, setBleLoadingFiles] = useState(false);

  // 分页状态（严格对齐第二大脑 10 条一页）
  const BLE_FILES_PAGE_SIZE = 10;
  const [bleFilesPage, setBleFilesPage] = useState(1);
  const bleFilesTotal = bleFiles.length;
  const bleFilesLastPage = Math.max(1, Math.ceil(bleFilesTotal / BLE_FILES_PAGE_SIZE));
  const paginatedBleFiles = React.useMemo(() => {
    const start = (bleFilesPage - 1) * BLE_FILES_PAGE_SIZE;
    return bleFiles.slice(start, start + BLE_FILES_PAGE_SIZE);
  }, [bleFiles, bleFilesPage]);

  // 转存与 Wi-Fi 状态
  const [showCardFilesModal, setShowCardFilesModal] = useState(false);
  const [deleteConfirmFile, setDeleteConfirmFile] = useState<BleRecordingFile | null>(null);
  const [deletingFileName, setDeletingFileName] = useState<string | null>(null);
  const [syncingFileNames, setSyncingFileNames] = useState<Set<string>>(new Set());
  const [syncProgress, setSyncProgress] = useState<Record<string, number>>({});
  const [showWifiSyncModal, setShowWifiSyncModal] = useState(false);
  const [wifiModalTarget, setWifiModalTarget] = useState<{ ssid: string; password?: string } | null>(null);
  const [openingWifiAp, setOpeningWifiAp] = useState(false);
  const [autoConnectingWifi, setAutoConnectingWifi] = useState(false);
  const [autoConnectFailed, setAutoConnectFailed] = useState(false);
  const [wifiConnecting, setWifiConnecting] = useState(false);
  const [wifiGuideCopied, setWifiGuideCopied] = useState(false);
  const [showUnbindModal, setShowUnbindModal] = useState(false);

  // 蓝牙设备选择弹窗相关状态
  const [showDevicePicker, setShowDevicePicker] = useState(false);
  const [discoveredDevices, setDiscoveredDevices] = useState<DiscoveredCardItem[]>([]);
  const [boundMacs, setBoundMacs] = useState<Set<string>>(new Set());
  const [connectingPickerDeviceId, setConnectingPickerDeviceId] = useState<string | null>(null);

  const originalWifiSsidRef = useRef<string | null>(null);
  const pendingSyncActionRef = useRef<(() => Promise<void>) | null>(null);
  const isWifiFlowRunningRef = useRef(false);

  // 判断是否任何文件正在转存中
  const isAnySyncing = syncingFileNames.size > 0;

  // 格式化字节大小
  const formatBytes = (bytes: number) => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  /**
   * 解析并格式化录音文件创建时间
   * 优先使用硬件上报的 createTime（秒级时间戳），若无则从文件名 RYYYYMMDD-HHmmss 中精准提取
   */
  const formatFileRecordTime = (file: BleRecordingFile): string => {
    if (file.createTime && file.createTime > 0) {
      const date = new Date(file.createTime * 1000);
      if (!isNaN(date.getTime())) {
        const y = date.getFullYear();
        const m = String(date.getMonth() + 1).padStart(2, '0');
        const d = String(date.getDate()).padStart(2, '0');
        const hh = String(date.getHours()).padStart(2, '0');
        const mm = String(date.getMinutes()).padStart(2, '0');
        return `${y}-${m}-${d} ${hh}:${mm}`;
      }
    }

    // 从文件名提取：R20261021-161845.opus -> 2026-10-21 16:18
    const match = file.name.match(/R?(\d{4})(\d{2})(\d{2})[-_](\d{2})(\d{2})(\d{2})?/i);
    if (match) {
      const [, y, m, d, hh, mm] = match;
      return `${y}-${m}-${d} ${hh}:${mm}`;
    }

    return '';
  };

  /**
   * 获取文件排序时间戳（毫秒），用于按最新时间倒序排序
   */
  const getFileSortTimestamp = (file: BleRecordingFile): number => {
    if (file.createTime && file.createTime > 0) {
      return file.createTime * 1000;
    }
    const match = file.name.match(/R?(\d{4})(\d{2})(\d{2})[-_](\d{2})(\d{2})(\d{2})?/i);
    if (match) {
      const [, y, m, d, hh, mm, ss = '00'] = match;
      const ts = new Date(`${y}-${m}-${d}T${hh}:${mm}:${ss}`).getTime();
      if (!isNaN(ts)) return ts;
    }
    return 0;
  };

  const [optimisticSavedNames, setOptimisticSavedNames] = useState<Set<string>>(new Set());

  // 等待系统外网与 DNS 恢复连通（最长等 5 秒，一旦检测到公网连通立刻放行）
  const waitForInternetRestored = async (maxTimeoutMs = 5000) => {
    const deadline = Date.now() + maxTimeoutMs;
    // 先做一次 800ms 的基础让渡，供操作系统触发断开热点与重新关联原 Wi-Fi
    await new Promise(resolve => setTimeout(resolve, 800));

    while (Date.now() < deadline) {
      try {
        const isOnline = await window.electron.recordingCardWifi?.checkOnline?.();
        if (isOnline) {
          return true;
        }
      } catch {
        // 忽略检查异常，继续轮询
      }
      await new Promise(resolve => setTimeout(resolve, 500));
    }
    return false;
  };

  /**
   * 严格基于 cardFileId 唯一识别录音卡文件是否已转存本机
   * 即使用户重命名或智能纪要改写了标题，cardFileId 永不改变！
   */
  const savedCardFileIdSet = React.useMemo(() => {
    const set = new Set<string>();
    for (const item of localRecordings) {
      if (item.cardFileId) {
        set.add(item.cardFileId);
        set.add(item.cardFileId.replace(/\.[^.]*$/, ''));
      }
      if (item.name) {
        set.add(item.name);
        set.add(item.name.replace(/\.[^.]*$/, ''));
      }
    }
    for (const name of optimisticSavedNames) {
      set.add(name);
      set.add(name.replace(/\.[^.]*$/, ''));
    }
    return set;
  }, [localRecordings, optimisticSavedNames]);

  const isFileSavedLocally = (fileName: string) => {
    const base = fileName.replace(/\.[^.]*$/, '');
    return savedCardFileIdSet.has(fileName) || savedCardFileIdSet.has(base);
  };

  // 卸载时断开连接与还原网络
  useEffect(() => {
    return () => {
      window.electron.recordingCardWifi?.disconnect?.(originalWifiSsidRef.current || undefined).catch(() => {});
      if (recordingCardBle.isConnected()) {
        recordingCardBle.closeWifi().catch(() => {});
        recordingCardBle.disconnect();
      }
    };
  }, []);

  // 刷新当前用户已绑定的卡列表（用于弹窗置顶与“曾连接过”高亮）
  const refreshBoundCards = async () => {
    try {
      const resp = await httpClient.request({ url: '/api/client/recording-card/list' });
      if (resp.ok && resp.data?.success && Array.isArray(resp.data?.data)) {
        const macs = new Set<string>(resp.data.data.map((c: any) => String(c.deviceMac).toLowerCase()));
        setBoundMacs(macs);
      }
    } catch {
      // 容错
    }
  };

  // 初始化加载当前用户已绑定的卡列表
  useEffect(() => {
    void refreshBoundCards();
  }, []);

  // 监听主进程推流过来的蓝牙设备列表
  useEffect(() => {
    const removeListener = window.electron.bluetoothDevice?.onDevicesDiscovered?.((devices) => {
      // 提取符合录音卡特征的列表
      const cardList: DiscoveredCardItem[] = devices.map((d) => ({
        deviceId: d.deviceId,
        deviceName: d.deviceName,
        deviceMac: d.deviceMac,
      }));

      // 智能无感直通策略：
      // 若雷达搜索到的候选录音卡【只有 1 张】，且该卡【属于曾连接过的合法卡 (boundMacs)】：
      // 直接秒级自动选中连接，完全省略弹窗打扰！
      if (
        cardList.length === 1 &&
        boundMacs.size > 0 &&
        boundMacs.has(cardList[0].deviceMac.toLowerCase())
      ) {
        const onlyDevice = cardList[0];
        recordingCardBle.setKnownPhysicalMac(onlyDevice.deviceMac);
        window.electron.bluetoothDevice?.selectDevice?.(onlyDevice.deviceId).catch(() => {});
        setShowDevicePicker(false);
        return;
      }

      // 存在多张卡（多卡共存场景）或遇到未绑定过的新卡时，优雅弹出列表供用户明确选择
      setDiscoveredDevices((prev) => {
        const map = new Map<string, DiscoveredCardItem>();
        for (const item of prev) map.set(item.deviceId, item);
        for (const dev of cardList) {
          map.set(dev.deviceId, dev);
        }
        return Array.from(map.values());
      });
      setShowDevicePicker(true);
    });

    return () => {
      if (removeListener) removeListener();
    };
  }, [boundMacs]);

  // 用户在弹窗中选中了某个设备
  const handleSelectDeviceFromPicker = async (deviceId: string) => {
    setConnectingPickerDeviceId(deviceId);
    try {
      // 找到该设备对应的真实物理 MAC 并记录给 recordingCardBle，确保上报与自愈使用同一权威 MAC
      const selectedItem = discoveredDevices.find((d) => d.deviceId === deviceId);
      if (selectedItem?.deviceMac) {
        recordingCardBle.setKnownPhysicalMac(selectedItem.deviceMac);
      }
      await window.electron.bluetoothDevice?.selectDevice?.(deviceId);
      setShowDevicePicker(false);
    } catch (err) {
      console.warn('选择设备异常:', err);
    } finally {
      setConnectingPickerDeviceId(null);
    }
  };

  // 用户关闭或取消设备弹窗
  const handleCloseDevicePicker = async () => {
    setShowDevicePicker(false);
    setConnectingPickerDeviceId(null);
    try {
      await window.electron.bluetoothDevice?.cancelDevice?.();
    } catch {
      // 忽略
    }
  };

  // 连接录音卡 (BLE 握手)
  const handleConnectBle = async () => {
    if (bleConnecting) return;
    setDiscoveredDevices([]);
    // 点击连接前先静默拉取最新的已绑定列表，确保弹窗展示“曾连接过”始终是最新状态
    void refreshBoundCards();
    let userId = 'local_user';
    try {
      const creds = await window.electron.auth.getAuthCredentials();
      if (creds?.userId) {
        userId = creds.userId;
      }
    } catch {
      // 容错
    }

    setBleConnecting(true);
    try {
      const handshakeInfo = await recordingCardBle.handshake(userId, () => {
        setBleDevice(null);
        setBleFiles([]);
      }, true);

      setBleDevice({
        name: handshakeInfo.deviceName || i18nService.t('recordingCardDefaultDeviceName'),
        sn: handshakeInfo.sn,
        battery: handshakeInfo.battery,
        freeKb: handshakeInfo.freeKb,
        totalKb: handshakeInfo.totalKb,
        wifiSsid: handshakeInfo.wifiSsid,
        wifiPassword: handshakeInfo.wifiPassword,
        wifiApOpened: false,
        wifiConnected: false,
      });

      onShowToast('success', i18nService.t('recordingCardConnectSuccessToast'));
      // 连接成功绑定后，立即刷新已绑定列表
      void refreshBoundCards();
      await loadBleFilesViaBle();
    } catch (err: any) {
      setShowDevicePicker(false);
      const rawMsg = err?.message || String(err);
      const isUserCancel =
        err?.name === 'NotFoundError' ||
        rawMsg.includes('User cancelled') ||
        rawMsg.includes('User cancelled the requestDevice() chooser');

      // 用户在弹窗中主动点击“取消”或关闭，属于正常交互退出，静默恢复，严禁误报错误 Toast
      if (isUserCancel) {
        return;
      }

      const isScanTimeout = rawMsg.includes('no device') || rawMsg.includes('NotFound');
      const tip = isScanTimeout
        ? i18nService.t('recordingCardScanFailedToast')
        : i18nService.t('recordingCardConnectFailedToast', { msg: rawMsg || '' });
      onShowToast('error', tip);
    } finally {
      setBleConnecting(false);
      setShowDevicePicker(false);
    }
  };

  // 通过 BLE 读取文件列表
  const loadBleFilesViaBle = async () => {
    setBleLoadingFiles(true);
    try {
      const files = await recordingCardBle.getFileListViaBle();
      const list: BleRecordingFile[] = files.map(f => ({
        name: f.file,
        file: f.file,
        size: f.size,
        duration: Math.round(f.duration_ms / 1000),
        createTime: f.creat_time,
      }));
      // 最新录音排在最前面 (降序倒排)
      list.sort((a, b) => getFileSortTimestamp(b) - getFileSortTimestamp(a));
      setBleFiles(list);
      setBleFilesPage(1);
    } catch (err: any) {
      onShowToast('error', i18nService.t('recordingCardFetchFilesFailedToast', { error: err?.message || '' }));
    } finally {
      setBleLoadingFiles(false);
    }
  };

  // 断开 BLE 连接
  const handleDisconnectBle = () => {
    if (recordingCardBle.isConnected()) {
      recordingCardBle.disconnect();
    }
    setBleDevice(null);
    setBleFiles([]);
    onShowToast('info', i18nService.t('recordingCardDisconnectedToast'));
  };

  // 解除绑定
  const handleUnbind = async () => {
    try {
      const mac = bleDevice?.name ? recordingCardBle.extractDeviceMac({ name: bleDevice.name, id: '' } as any) : '';
      await recordingCardBle.unbind();
      recordingCardBle.disconnect();
      if (bleDevice?.sn || mac) {
        void httpClient.request({
          url: '/api/client/recording-card/unbind',
          method: 'POST',
          body: {
            sn: bleDevice?.sn,
            deviceMac: mac,
          },
        }).catch(() => {});
      }
      setBleDevice(null);
      setBleFiles([]);
      setShowUnbindModal(false);
      onShowToast('success', i18nService.t('recordingCardUnboundToast'));
    } catch (err: any) {
      onShowToast('error', i18nService.t('recordingCardUnbindFailedToast', { error: err?.message || String(err) }));
    }
  };

  // 关闭 Wi-Fi 热点并切回外网与蓝牙
  const handleCloseWifi = async () => {
    try {
      await window.electron.recordingCardWifi?.disconnect?.(originalWifiSsidRef.current || undefined);
    } catch {
      // 忽略
    }
    try {
      await recordingCardBle.closeWifi();
    } catch {
      // 忽略
    }
    setBleDevice(prev => (prev ? { ...prev, wifiConnected: false, wifiApOpened: false } : null));

    // 录音卡关闭 Wi-Fi 后会自动重启蓝牙广播，静默重连
    setTimeout(async () => {
      try {
        await recordingCardBle.reconnect(5, 1500);
      } catch {
        // 忽略
      }
    }, 1000);
  };

  // 单个文件转存核心业务逻辑 (100% 纯本地落盘)
  const executeTransferOne = async (file: BleRecordingFile) => {
    if (syncingFileNames.has(file.name)) return;
    setSyncingFileNames(prev => new Set(prev).add(file.name));
    setSyncProgress(prev => ({ ...prev, [file.name]: 1 }));

    let removeProgressListener: (() => void) | null = null;
    let wifiClosed = false;

    try {
      // 1. 注册进度监听并下载音频流
      removeProgressListener = window.electron.recordingCardWifi.onDownloadProgress((data: any) => {
        if (data.filename === file.file) {
          const percent = file.size > 0 ? Math.min(95, Math.round((data.receivedBytes / file.size) * 95)) : 50;
          setSyncProgress(prev => ({ ...prev, [file.name]: Math.max(1, percent) }));
        }
      });

      const res = await window.electron.recordingCardWifi.downloadFile(file.file);
      if (!res.success || !res.data) {
        throw new Error(res.error || i18nService.t('recordingCardEmptyFileError'));
      }
      setSyncProgress(prev => ({ ...prev, [file.name]: 96 }));

      // 2. 封装为标准 Ogg Opus
      const oggOpusBytes = wrapRawOpusToOgg(res.data);
      const oggBuffer = oggOpusBytes.buffer.slice(
        oggOpusBytes.byteOffset,
        oggOpusBytes.byteOffset + oggOpusBytes.byteLength,
      ) as ArrayBuffer;

      // 3. 关闭录音卡 Wi-Fi，立即切回原系统外网与恢复蓝牙
      wifiClosed = true;
      await handleCloseWifi();

      // 动态探活等待操作系统的外网 Wi-Fi 重新建立与 DNS 连通稳定，彻底杜绝转写立即发起时报 net::ERR_NETWORK_CHANGED
      await waitForInternetRestored();

      // 4. 调用主进程原子化保存到本机磁盘目录 (userData/recordings)
      const base = file.name.replace(/\.[^.]*$/, '');
      const saveFilename = `${base}.ogg`;
      const saveRes = await window.electron.localRecordings?.saveAudioFile?.(saveFilename, oggBuffer);
      if (!saveRes?.success || !saveRes.data) {
        throw new Error(saveRes?.error || i18nService.t('recordingCardSaveAudioLocalFailed'));
      }

      // 5. 写入本地 SQLite 表
      const id = `rec_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const durationSec = file.duration || 0;
      const durationMs = Math.round(durationSec * 1000);
      const durationStr = formatAudioDuration(durationSec);

      const newItem: LocalRecordingItem = {
        id,
        name: file.name,
        title: base,
        localPath: saveRes.data.localPath,
        duration: durationStr,
        durationMs,
        size: saveRes.data.size,
        sourceType: 'card',
        status: LocalRecordingStatus.Pending,
        cardFileId: file.name, // 录音卡硬件唯一物理标识，永不改变
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };

      await window.electron.localRecordings?.upsertRecord?.(newItem);
      setSyncProgress(prev => ({ ...prev, [file.name]: 100 }));
      setOptimisticSavedNames(prev => new Set(prev).add(file.name));
      onShowToast('success', i18nService.t('recordingCardSaveSingleSuccessToast', { name: base }));
      await onLocalRecordingsChanged();
    } catch (err: any) {
      if (!wifiClosed) {
        await handleCloseWifi();
      }
      onShowToast('error', i18nService.t('recordingCardSaveFailedToast', { error: err?.message || String(err) }));
    } finally {
      if (removeProgressListener) {
        removeProgressListener();
      }
      setSyncingFileNames(prev => {
        const next = new Set(prev);
        next.delete(file.name);
        return next;
      });
      setSyncProgress(prev => {
        const next = { ...prev };
        delete next[file.name];
        return next;
      });
    }
  };

  // 批量全部转存核心业务逻辑 (100% 纯本地落盘)
  const executeTransferAll = async (targets: BleRecordingFile[]) => {
    if (targets.length === 0) return;

    let removeProgressListener: (() => void) | null = null;
    let wifiClosed = false;

    try {
      const downloadedList: { file: BleRecordingFile; oggBuffer: ArrayBuffer; base: string }[] = [];

      for (const f of targets) {
        setSyncingFileNames(prev => new Set(prev).add(f.name));
        setSyncProgress(prev => ({ ...prev, [f.name]: 1 }));

        if (removeProgressListener) {
          removeProgressListener();
        }
        removeProgressListener = window.electron.recordingCardWifi.onDownloadProgress((data: any) => {
          if (data.filename === f.file) {
            const percent = f.size > 0 ? Math.min(95, Math.round((data.receivedBytes / f.size) * 95)) : 50;
            setSyncProgress(prev => ({ ...prev, [f.name]: Math.max(1, percent) }));
          }
        });

        try {
          const res = await window.electron.recordingCardWifi.downloadFile(f.file);
          if (res.success && res.data) {
            const base = f.name.replace(/\.[^.]*$/, '');
            const oggOpusBytes = wrapRawOpusToOgg(res.data);
            const oggBuffer = oggOpusBytes.buffer.slice(
              oggOpusBytes.byteOffset,
              oggOpusBytes.byteOffset + oggOpusBytes.byteLength,
            ) as ArrayBuffer;
            downloadedList.push({ file: f, oggBuffer, base });
            setSyncProgress(prev => ({ ...prev, [f.name]: 96 }));
          }
        } catch (downloadErr: any) {
          console.warn('[RecordingCardHardwarePanel] 下载文件失败:', f.name, downloadErr);
        }
      }

      // 关闭 Wi-Fi 热点，恢复蓝牙与系统网络
      wifiClosed = true;
      await handleCloseWifi();

      // 动态探活等待操作系统的外网 Wi-Fi 重新建立与 DNS 连通稳定，彻底杜绝转写立即发起时报 net::ERR_NETWORK_CHANGED
      await waitForInternetRestored();

      // 将下载好的文件批量保存到本地磁盘并落库
      let successCount = 0;
      for (const item of downloadedList) {
        try {
          const saveFilename = `${item.base}.ogg`;
          const saveRes = await window.electron.localRecordings?.saveAudioFile?.(saveFilename, item.oggBuffer);
          if (saveRes?.success && saveRes.data) {
            const id = `rec_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
            const durationSec = item.file.duration || 0;
            const newItem: LocalRecordingItem = {
              id,
              name: item.file.name,
              title: item.base,
              localPath: saveRes.data.localPath,
              duration: formatAudioDuration(durationSec),
              durationMs: Math.round(durationSec * 1000),
              size: saveRes.data.size,
              sourceType: 'card',
              status: LocalRecordingStatus.Pending,
              cardFileId: item.file.name,
              createdAt: Date.now(),
              updatedAt: Date.now(),
            };
            await window.electron.localRecordings?.upsertRecord?.(newItem);
            setSyncProgress(prev => ({ ...prev, [item.file.name]: 100 }));
            setSyncingFileNames(prev => {
              const next = new Set(prev);
              next.delete(item.file.name);
              return next;
            });
            setOptimisticSavedNames(prev => new Set(prev).add(item.file.name));
            successCount++;
          }
        } catch (saveErr) {
          console.warn('[RecordingCardHardwarePanel] 批量落库保存失败:', item.base, saveErr);
        }
      }

      onShowToast('success', i18nService.t('recordingCardBatchSaveSuccessToast', { count: successCount }));
      await onLocalRecordingsChanged();
    } catch (err: any) {
      if (!wifiClosed) {
        await handleCloseWifi();
      }
      onShowToast('error', i18nService.t('recordingCardBatchSaveExceptionToast', { error: err?.message || String(err) }));
    } finally {
      if (removeProgressListener) {
        removeProgressListener();
      }
      setSyncingFileNames(new Set());
      setSyncProgress({});
    }
  };

  // 唤醒 Wi-Fi AP 并调度转存任务
  const triggerWifiFlow = async (action: () => Promise<void>) => {
    if (!bleDevice || isWifiFlowRunningRef.current) return;
    isWifiFlowRunningRef.current = true;
    pendingSyncActionRef.current = action;

    // 独立保存 Wi-Fi 连接凭证快照，使 Wi-Fi 弹窗与底层蓝牙连接状态彻底解耦
    const targetWifi = {
      ssid: bleDevice.wifiSsid,
      password: bleDevice.wifiPassword,
    };
    setWifiModalTarget(targetWifi);
    setShowWifiSyncModal(true);
    setAutoConnectFailed(false);

    try {
      const currentWifi = await window.electron.recordingCardWifi.getCurrentWifi();
      if (currentWifi && currentWifi !== bleDevice.wifiSsid) {
        originalWifiSsidRef.current = currentWifi;
      }
    } catch {
      // 忽略
    }

    if (!bleDevice.wifiApOpened) {
      setOpeningWifiAp(true);
      setAutoConnectingWifi(false);
      try {
        // 按需自愈：若当前蓝牙已断开（例如刚刚删除文件后硬件短暂复位），优先尝试静默回连
        if (!recordingCardBle.isConnected()) {
          try {
            await recordingCardBle.reconnect(2, 1000);
          } catch {
            throw new Error(i18nService.t('recordingCardBleInterruptedError'));
          }
        }
        await recordingCardBle.openWifi();
        setBleDevice(prev => (prev ? { ...prev, wifiApOpened: true } : null));
        await new Promise(r => setTimeout(r, 3500));
      } catch (err: any) {
        setOpeningWifiAp(false);
        setShowWifiSyncModal(false);
        isWifiFlowRunningRef.current = false;
        pendingSyncActionRef.current = null;
        onShowToast('error', i18nService.t('recordingCardWakeWifiFailedToast', { error: err?.message || String(err) }));
        return;
      } finally {
        setOpeningWifiAp(false);
      }
    }

    const hasSaved = await window.electron.recordingCardWifi.hasSavedWifi(bleDevice.wifiSsid).catch(() => false);
    if (!hasSaved) {
      setAutoConnectingWifi(false);
      setAutoConnectFailed(false);
      isWifiFlowRunningRef.current = false;
      return;
    }

    setAutoConnectingWifi(true);
    setAutoConnectFailed(false);
    void runAutoConnectWifi(bleDevice.wifiSsid, bleDevice.wifiPassword, action);
  };

  // 执行自动直连录音卡 Wi-Fi
  const runAutoConnectWifi = async (ssid: string, password?: string, syncAction?: () => Promise<void>) => {
    setAutoConnectingWifi(true);
    setAutoConnectFailed(false);

    try {
      const autoRes = await window.electron.recordingCardWifi.autoConnect(ssid, password);
      if (!autoRes.success) {
        throw new Error(autoRes.error || i18nService.t('recordingCardWifiConnectTimeoutError'));
      }

      const socketDeadline = Date.now() + 16000;
      let socketConnected = false;
      let lastSocketErr = '';

      while (Date.now() < socketDeadline) {
        try {
          const res = await window.electron.recordingCardWifi.connect();
          if (res.success) {
            socketConnected = true;
            break;
          }
          lastSocketErr = res.error || '';
        } catch (sockErr: any) {
          lastSocketErr = sockErr?.message || String(sockErr);
        }
        await new Promise(r => setTimeout(r, 600));
      }

      if (!socketConnected) {
        throw new Error(lastSocketErr || i18nService.t('recordingCardWifiSocketNotReadyError'));
      }

      isWifiFlowRunningRef.current = false;
      setBleDevice(prev => (prev ? { ...prev, wifiConnected: true } : null));
      setShowWifiSyncModal(false);
      setAutoConnectingWifi(false);

      const act = syncAction || pendingSyncActionRef.current;
      if (act) {
        pendingSyncActionRef.current = null;
        await act();
      }
    } catch {
      isWifiFlowRunningRef.current = false;
      setAutoConnectingWifi(false);
      setAutoConnectFailed(true);
    }
  };

  // 手动确认连入 Wi-Fi
  const handleConfirmWifiManual = async () => {
    if (!wifiModalTarget || wifiConnecting) return;
    setWifiConnecting(true);
    isWifiFlowRunningRef.current = true;

    try {
      // 1. 前置探测电脑当前实际连入的 Wi-Fi：若尚未连上录音卡热点，直接快速拦截提示，避免干等超时
      const currentWifi = await window.electron.recordingCardWifi.getCurrentWifi().catch(() => null);
      if (currentWifi !== null && currentWifi !== wifiModalTarget.ssid) {
        throw new Error(`请先在系统 Wi-Fi 列表中连入「${wifiModalTarget.ssid}」后再试`);
      }

      // 2. 已连入目标热点时，给足 20 秒供 Windows/macOS DHCP 分配 192.168.1.x 局域网 IP 并建立 Socket
      const socketDeadline = Date.now() + 20000;
      let socketConnected = false;
      let lastSocketErr = '';

      while (Date.now() < socketDeadline) {
        try {
          const res = await window.electron.recordingCardWifi.connect();
          if (res.success) {
            socketConnected = true;
            break;
          }
          lastSocketErr = res.error || '';
        } catch (sockErr: any) {
          lastSocketErr = sockErr?.message || String(sockErr);
        }
        await new Promise(r => setTimeout(r, 600));
      }

      if (!socketConnected) {
        throw new Error(lastSocketErr || i18nService.t('recordingCardWifiSyncConnectFailedError'));
      }

      isWifiFlowRunningRef.current = false;
      setBleDevice(prev => (prev ? { ...prev, wifiConnected: true } : null));
      setShowWifiSyncModal(false);
      setWifiModalTarget(null);

      const act = pendingSyncActionRef.current;
      if (act) {
        pendingSyncActionRef.current = null;
        await act();
      }
    } catch (err: any) {
      isWifiFlowRunningRef.current = false;
      onShowToast('error', i18nService.t('recordingCardEstablishConnectionFailedToast', { error: err?.message || String(err) }));
    } finally {
      setWifiConnecting(false);
    }
  };

  const handleCancelWifiSync = () => {
    setShowWifiSyncModal(false);
    setWifiModalTarget(null);
    setAutoConnectingWifi(false);
    setAutoConnectFailed(false);
    setWifiConnecting(false);
    setOpeningWifiAp(false);
    isWifiFlowRunningRef.current = false;
    pendingSyncActionRef.current = null;
    recordingCardBle.abortBleOperations();

    // 闭环兜底：若录音卡当前已唤醒了 Wi-Fi AP 模式，退出弹窗时必须主动关闭 Wi-Fi 并唤醒蓝牙
    if (bleDevice?.wifiApOpened || wifiModalTarget) {
      void handleCloseWifi();
    }
  };

  /** 从录音卡硬件删除文件（物理删除卡内文件，绝对不触碰电脑本地数据库与本地音频） */
  const handleDeleteCardFile = async (file: BleRecordingFile) => {
    if (deletingFileName || isAnySyncing) return;
    setDeletingFileName(file.name);
    try {
      const ok = await recordingCardBle.deleteFileFromDevice(file.name);
      if (!ok) {
        throw new Error(i18nService.t('recordingCardHardwareDeleteRefusedError'));
      }
      onShowToast('success', i18nService.t('recordingCardHardwareFileDeletedToast', { name: file.name }));
      // 从当前列表移除
      setBleFiles(prev => prev.filter(f => f.name !== file.name));
      // 自动刷新硬件存储容量
      try {
        const cap = await recordingCardBle.getStorageCapacity();
        setBleDevice(prev => (prev ? { ...prev, freeKb: cap.freeKb, totalKb: cap.totalKb } : null));
      } catch {
        // 容量刷新失败不影响删除结果
      }
    } catch (err: any) {
      onShowToast('error', i18nService.t('recordingCardDeleteHardwareFileFailedToast', { error: err?.message || String(err) }));
    } finally {
      setDeletingFileName(null);
      setDeleteConfirmFile(null);
    }
  };

  const unsavedFiles = bleFiles.filter(f => !isFileSavedLocally(f.name));

  return (
    <div className="space-y-3">
      {/* 录音卡设备卡片：完全迁移自第二大脑真实硬件控制栏 */}
      {bleDevice ? (
        <div className="bg-white border border-[#ebebee] rounded-[14px] p-[12px_16px] shadow-[0_1px_3px_rgba(28,28,30,0.03)] space-y-3">
          <div className="flex items-center justify-between gap-3">
            {/* 左侧设备基础信息 */}
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-[12px] bg-[var(--lobster-primary-muted)] border border-[#f3c8ab] text-[var(--lobster-primary-hover)] flex items-center justify-center text-lg shrink-0">
                🎙
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[14px] font-bold text-[#1c1c1e] truncate">{bleDevice.name}</span>
                  {bleDevice.wifiConnected ? (
                    <span className="text-[10px] font-semibold text-[#2f9e58] bg-[#eef7f0] border border-[#cfe8d6] px-1.5 py-0.5 rounded-[5px]">
                      {i18nService.t('recordingCardWifiSpeedChannelReady')}
                    </span>
                  ) : bleDevice.wifiApOpened ? (
                    <span className="text-[10px] font-semibold text-[var(--lobster-primary-hover)] bg-[var(--lobster-primary-muted)] border border-[#f8d9c6] px-1.5 py-0.5 rounded-[5px]">
                      {i18nService.t('recordingCardHotspotActiveWaiting')}
                    </span>
                  ) : (
                    <span className="text-[10px] font-semibold text-[#1a6ff2] bg-[#eaf2ff] border border-[#cfe0ff] px-1.5 py-0.5 rounded-[5px]">
                      {i18nService.t('recordingCardBleConnected')}
                    </span>
                  )}
                </div>
                <div className="text-[11.5px] text-[#8b8b90] mt-0.5 tabular-nums">
                  {i18nService.t('recordingCardDeviceStats', {
                    battery: bleDevice.battery,
                    freeGb: (bleDevice.freeKb / (1024 * 1024)).toFixed(1),
                    totalGb: (bleDevice.totalKb / (1024 * 1024)).toFixed(1),
                  })}
                </div>
              </div>
            </div>

            {/* 右侧操作按钮组 */}
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setShowCardFilesModal(true)}
                className="rounded-[8px] bg-[var(--lobster-primary)] hover:bg-[var(--lobster-primary-hover)] px-3.5 py-1.5 text-[12px] font-medium text-white shadow-xs transition-colors cursor-pointer flex items-center gap-1.5"
              >
                <span>{i18nService.t('recordingCardManageRecordingsBtn')}</span>
                <span className="bg-white/20 px-1.5 py-0.2 rounded-full text-[11px] font-semibold">
                  {bleFiles.length}
                </span>
                {unsavedFiles.length > 0 && (
                  <span className="w-2 h-2 rounded-full bg-yellow-300 animate-pulse" title={i18nService.t('recordingCardPendingTransferTooltip', { count: unsavedFiles.length })} />
                )}
              </button>

              {bleDevice.wifiConnected ? (
                <button
                  type="button"
                  onClick={handleCloseWifi}
                  className="rounded-[8px] border border-[#ebebee] bg-white px-2.5 py-1.5 text-[12px] font-medium text-[#505055] hover:border-[#c6c6cc] transition-colors cursor-pointer"
                  title={i18nService.t('recordingCardCloseWifiTooltip')}
                >
                  {i18nService.t('recordingCardCloseWifiBtn')}
                </button>
              ) : bleDevice.wifiApOpened ? (
                <button
                  type="button"
                  onClick={() => setShowWifiSyncModal(true)}
                  className="rounded-[8px] border border-[#f3c8ab] bg-[var(--lobster-primary-muted)] px-2.5 py-1.5 text-[12px] font-medium text-[var(--lobster-primary-hover)] hover:bg-[#ffe8db] transition-colors cursor-pointer"
                >
                  {i18nService.t('recordingCardConnectHotspotBtn')}
                </button>
              ) : null}

              <button
                type="button"
                onClick={handleDisconnectBle}
                className="rounded-[8px] border border-[#ebebee] bg-white px-2.5 py-1.5 text-[12px] font-medium text-[#505055] hover:border-[#c6c6cc] hover:text-[#1c1c1e] transition-colors cursor-pointer"
              >
                {i18nService.t('recordingCardDisconnectBtn')}
              </button>

              <button
                type="button"
                onClick={() => setShowUnbindModal(true)}
                className="rounded-[8px] border border-[#f3c8ab] bg-[#fff7f4] px-2.5 py-1.5 text-[12px] font-medium text-[#d4380d] hover:bg-[#ffefe8] transition-colors cursor-pointer"
              >
                {i18nService.t('recordingCardUnbindBtn')}
              </button>
            </div>
          </div>
        </div>
      ) : (
        /* 未连接引导卡片 */
        <div className="bg-white border border-dashed border-[#ebebee] rounded-[14px] p-[12px_16px] shadow-[0_1px_3px_rgba(28,28,30,0.03)] flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-[12px] bg-[#f4f4f6] border border-[#ebebee] flex items-center justify-center text-lg text-[#8b8b90] shrink-0">
              🎙
            </div>
            <div>
              <div className="text-[13.5px] font-semibold text-[#1c1c1e]">{i18nService.t('recordingCardNotConnectedTitle')}</div>
              <div className="text-[11.5px] text-[#8b8b90] mt-0.5">
                {i18nService.t('recordingCardNotConnectedDesc')}
              </div>
            </div>
          </div>
          <button
            type="button"
            disabled={bleConnecting}
            onClick={handleConnectBle}
            className="rounded-[8px] bg-[var(--lobster-primary)] hover:bg-[var(--lobster-primary-hover)] px-3.5 py-1.5 text-[12.5px] font-medium text-white shadow-xs transition-colors shrink-0 disabled:opacity-50 cursor-pointer"
          >
            {bleConnecting ? i18nService.t('recordingCardConnectingBtn') : i18nService.t('recordingCardConnectBtn')}
          </button>
        </div>
      )}

      {/* 卡内录音文件管理弹窗（大视口弹窗，彻底释放下方工作台空间） */}
      {showCardFilesModal && bleDevice && (
        <Modal
          isOpen={true}
          onClose={() => setShowCardFilesModal(false)}
          onEscape={() => setShowCardFilesModal(false)}
          overlayClassName="fixed inset-0 z-[90] flex items-center justify-center bg-black/45 backdrop-blur-2xs"
          className="w-[720px] max-w-[92vw] max-h-[85vh] flex flex-col bg-white rounded-[16px] shadow-[0_24px_60px_rgba(0,0,0,0.2)] border border-[#ebebee] overflow-hidden"
        >
          {/* 弹窗 Header */}
          <div className="flex items-center justify-between px-6 py-4 border-b border-[#ebebee] shrink-0 bg-[#fafafb]">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-[8px] bg-[var(--lobster-primary-muted)] text-[var(--lobster-primary)] flex items-center justify-center text-base">
                🎙
              </div>
              <div>
                <h3 className="text-[15px] font-semibold text-[#1c1c1e]">{i18nService.t('recordingCardModalTitle')}</h3>
                <div className="text-[12px] text-[#8b8b90] mt-0.5">
                  <span dangerouslySetInnerHTML={{ __html: i18nService.t('recordingCardModalStatsText', { total: bleFiles.length, unsaved: unsavedFiles.length }) }} />
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={bleLoadingFiles || isAnySyncing}
                onClick={loadBleFilesViaBle}
                className="rounded-[7px] border border-[#ebebee] bg-white px-3 py-1.5 text-[12px] font-medium text-[#505055] hover:border-[#c6c6cc] hover:text-[#1c1c1e] transition-colors disabled:opacity-40 cursor-pointer"
              >
                {bleLoadingFiles ? i18nService.t('recordingCardModalRefreshingBtn') : i18nService.t('recordingCardModalRefreshBtn')}
              </button>
              <button
                type="button"
                disabled={isAnySyncing || bleLoadingFiles || unsavedFiles.length === 0}
                onClick={() => triggerWifiFlow(() => executeTransferAll(unsavedFiles))}
                className={`rounded-[7px] px-3.5 py-1.5 text-[12px] font-medium shadow-xs transition-colors ${
                  isAnySyncing || bleLoadingFiles || unsavedFiles.length === 0
                    ? 'bg-[#f4f4f5] text-[#a1a1aa] border border-[#e4e4e7] cursor-not-allowed'
                    : 'bg-[var(--lobster-primary)] hover:bg-[var(--lobster-primary-hover)] text-white cursor-pointer'
                }`}
              >
                {isAnySyncing ? i18nService.t('recordingCardModalSavingAllBtn') : i18nService.t('recordingCardModalSaveAllBtn')}
              </button>
              <button
                type="button"
                onClick={() => setShowCardFilesModal(false)}
                className="ml-2 w-8 h-8 rounded-[8px] text-[#8b8b90] hover:text-[#1c1c1e] hover:bg-[#ebebee] flex items-center justify-center text-lg transition-colors cursor-pointer"
              >
                ✕
              </button>
            </div>
          </div>

          {/* 弹窗 Body: 录音卡内文件列表 */}
          <div className="flex-1 min-h-[320px] max-h-[55vh] overflow-y-auto [scrollbar-gutter:stable] p-6 space-y-2.5">
            {bleLoadingFiles ? (
              <div className="py-16 text-center text-[13px] text-[#8b8b90]">
                <div className="w-6 h-6 border-2 border-[var(--lobster-primary)]/20 border-t-[var(--lobster-primary)] rounded-full animate-spin mx-auto mb-2" />
                {i18nService.t('recordingCardModalReadingList')}
              </div>
            ) : bleFiles.length === 0 ? (
              <div className="py-16 text-center text-[13px] text-[#8b8b90]">{i18nService.t('recordingCardModalEmptyFiles')}</div>
            ) : (
              paginatedBleFiles.map((file, idx) => {
                const isSaved = isFileSavedLocally(file.name);
                const isSyncing = !isSaved && syncingFileNames.has(file.name);
                const prog = syncProgress[file.name] ?? 0;

                return (
                  <div
                    key={`${file.name}-${idx}`}
                    className="flex items-center gap-3.5 p-3 rounded-[12px] border border-[#ebebee] bg-[#fafafb] hover:bg-white hover:border-[#f3c8ab]/60 transition-all shadow-[0_1px_2px_rgba(0,0,0,0.02)]"
                  >
                    <div className="w-8 h-8 rounded-[8px] bg-[var(--lobster-primary-muted)] text-[var(--lobster-primary-hover)] flex items-center justify-center text-sm shrink-0">
                      🎧
                    </div>
                    <div className="flex-1 min-w-0">
                      <div className="text-[13.5px] font-medium text-[#1c1c1e] truncate">{file.name}</div>
                      <div className="text-[11.5px] text-[#8b8b90] mt-0.5 flex items-center gap-1.5 tabular-nums">
                        {formatFileRecordTime(file) && (
                          <>
                            <span>{formatFileRecordTime(file)}</span>
                            <span>·</span>
                          </>
                        )}
                        <span>{formatAudioDuration(file.duration)}</span>
                        <span>·</span>
                        <span>{formatBytes(file.size)}</span>
                      </div>
                      {isSyncing && (
                        <div className="mt-1.5 h-1.5 w-full bg-[#ebebee] rounded-full overflow-hidden">
                          <div
                            className="h-full bg-[var(--lobster-primary)] rounded-full transition-all duration-200"
                            style={{ width: `${prog}%` }}
                          />
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {isSyncing ? (
                        <span className="text-[11px] font-medium text-[#1a6ff2] bg-[#eaf2ff] border border-[#cfe0ff] px-2.5 py-1 rounded-[6px]">
                          {i18nService.t('recordingCardModalTransferringProg', { prog })}
                        </span>
                      ) : isSaved ? (
                        <span className="text-[11px] font-medium text-[#2f9e58] bg-[#eef7f0] border border-[#cfe8d6] px-2.5 py-1 rounded-[6px]">
                          {i18nService.t('recordingCardModalTransferred')}
                        </span>
                      ) : null}

                      {!isSaved && (
                        <button
                          type="button"
                          disabled={isAnySyncing || deletingFileName === file.name}
                          onClick={() => triggerWifiFlow(() => executeTransferOne(file))}
                          className={`rounded-[7px] px-3 py-1.5 text-[12px] font-medium transition-colors ${
                            isAnySyncing || deletingFileName === file.name
                              ? 'border border-[#ebebee] text-[#a1a1aa] bg-white cursor-not-allowed'
                              : 'border border-[#f3c8ab] bg-[var(--lobster-primary-muted)] text-[var(--lobster-primary-hover)] hover:bg-[#ffe9dd] cursor-pointer'
                          }`}
                        >
                          {isSyncing ? i18nService.t('recordingCardModalSavingLocalBtn') : i18nService.t('recordingCardModalSaveLocalBtn')}
                        </button>
                      )}

                      {/* 从录音卡硬件删除按钮 */}
                      <button
                        type="button"
                        disabled={isAnySyncing || deletingFileName === file.name}
                        onClick={() => setDeleteConfirmFile(file)}
                        className="rounded-[7px] border border-[#ebebee] hover:border-[#fca5a5] hover:bg-[#fff5f5] p-1.5 text-[#8b8b90] hover:text-[#dc2626] transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                        title={i18nService.t('recordingCardModalDeleteFileTooltip')}
                      >
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                          <polyline points="3 6 5 6 21 6" />
                          <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                          <line x1="10" y1="11" x2="10" y2="17" />
                          <line x1="14" y1="11" x2="14" y2="17" />
                        </svg>
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* 弹窗 Footer: 分页器 */}
          {bleFilesLastPage > 1 && (
            <div className="flex items-center justify-between px-6 py-3 border-t border-[#ebebee] text-[12px] select-none shrink-0 bg-[#fafafb]">
              <span className="text-[#8b8b90] text-[12px]">
                <span dangerouslySetInnerHTML={{ __html: i18nService.t('recordingCardModalPageText', { page: bleFilesPage, lastPage: bleFilesLastPage }) }} />
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={bleFilesPage <= 1}
                  onClick={() => setBleFilesPage(p => Math.max(1, p - 1))}
                  className="h-7 px-3 rounded-[7px] border border-[#ebebee] bg-white hover:bg-[#f4f4f6] font-medium text-[#505055] hover:text-[#1c1c1e] transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                >
                  {i18nService.t('recordingCardModalPrevPage')}
                </button>
                <button
                  type="button"
                  disabled={bleFilesPage >= bleFilesLastPage}
                  onClick={() => setBleFilesPage(p => Math.min(bleFilesLastPage, p + 1))}
                  className="h-7 px-3 rounded-[7px] border border-[#ebebee] bg-white hover:bg-[#f4f4f6] font-medium text-[#505055] hover:text-[#1c1c1e] transition-colors disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
                >
                  {i18nService.t('recordingCardModalNextPage')}
                </button>
              </div>
            </div>
          )}
        </Modal>
      )}

      {/* Wi-Fi 极速同步转存引导模态框（与 bleDevice 解耦，防止开启热点时蓝牙断开导致弹窗闪退） */}
      {showWifiSyncModal && wifiModalTarget && (
        <Modal
          isOpen={true}
          onClose={handleCancelWifiSync}
          onEscape={handleCancelWifiSync}
          overlayClassName="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 backdrop-blur-2xs"
          className="w-[440px] bg-white rounded-[14px] p-5 shadow-[0_20px_50px_rgba(0,0,0,0.18)] border border-[#ebebee]"
        >
          <div className="flex items-center justify-between pb-3 border-b border-[#ebebee] mb-3">
            <h4 className="text-[14px] font-semibold text-[#1c1c1e]">{i18nService.t('recordingCardWifiModalTitle')}</h4>
            <button
              type="button"
              onClick={handleCancelWifiSync}
              className="text-[#8b8b90] hover:text-[#1c1c1e] text-[14px] cursor-pointer"
            >
              ✕
            </button>
          </div>

          {openingWifiAp ? (
            <div className="py-8 flex flex-col items-center justify-center gap-3 text-[12px] text-[#8b8b90]">
              <div className="w-6 h-6 border-2 border-[var(--lobster-primary)]/20 border-t-[var(--lobster-primary)] rounded-full animate-spin" />
              <span>{i18nService.t('recordingCardWifiModalWaking')}</span>
            </div>
          ) : autoConnectingWifi ? (
            <div className="py-3 flex flex-col items-center justify-center gap-3 text-center">
              <div className="relative flex items-center justify-center">
                <div className="w-12 h-12 rounded-full bg-[var(--lobster-primary-muted)] flex items-center justify-center text-xl">
                  📡
                </div>
                <div className="absolute inset-0 rounded-full border-2 border-[var(--lobster-primary)] border-t-transparent animate-spin" />
              </div>
              <div className="space-y-0.5">
                <div className="text-[12px] font-bold text-[#1c1c1e]">
                  {i18nService.t('recordingCardWifiModalConnecting')}
                </div>
                <div className="text-[11px] text-[var(--lobster-primary)] font-mono font-bold">
                  {wifiModalTarget.ssid}
                </div>
              </div>
              <div className="text-[11px] text-[#8b8b90] leading-relaxed px-4">
                {i18nService.t('recordingCardWifiModalExplanation')}
              </div>
              <button
                type="button"
                onClick={handleCancelWifiSync}
                className="mt-2 text-[12px] px-3.5 py-1 rounded-[7px] border border-[#ebebee] hover:border-[#c6c6cc] text-[#505055]"
              >
                {i18nService.t('cancel')}
              </button>
            </div>
          ) : (
            <div className="space-y-3.5 text-[12px]">
              {autoConnectFailed && (
                <div className="p-2.5 rounded-[8px] bg-[var(--lobster-primary-muted)] border border-[#f8d9c6] text-[var(--lobster-primary-hover)] text-[11px] flex items-center justify-between gap-2">
                  <span>{i18nService.t('recordingCardWifiModalManualConnectTitle')}</span>
                  <button
                    type="button"
                    onClick={() => void runAutoConnectWifi(wifiModalTarget.ssid, wifiModalTarget.password)}
                    className="text-[var(--lobster-primary)] underline font-semibold cursor-pointer shrink-0"
                  >
                    {i18nService.t('retry')}
                  </button>
                </div>
              )}
              <div className="p-3 rounded-[10px] bg-[#fafafb] border border-[#ebebee] space-y-2">
                <div className="text-[11.5px] font-semibold text-[#1c1c1e]">
                  {i18nService.t('recordingCardWifiModalStep1')}
                </div>
                <div className="space-y-2">
                  <div className="flex items-center justify-between p-2 rounded-[7px] bg-white border border-[#ebebee]">
                    <span className="text-[#8b8b90] text-[11px]">Wi-Fi SSID</span>
                    <span className="font-mono font-bold text-[#1c1c1e] select-all">{wifiModalTarget.ssid}</span>
                  </div>
                  <div className="flex items-center justify-between p-2 rounded-[7px] bg-white border border-[#ebebee]">
                    <span className="text-[#8b8b90] text-[11px]">Wi-Fi Password</span>
                    <div className="flex items-center gap-2">
                      <span className="font-mono font-bold text-[#1c1c1e] select-all">{wifiModalTarget.password || '12345678'}</span>
                      <button
                        type="button"
                        onClick={async () => {
                          const ok = await copyTextToClipboard(wifiModalTarget.password || '12345678');
                          if (ok) {
                            setWifiGuideCopied(true);
                            setTimeout(() => setWifiGuideCopied(false), 2000);
                          }
                        }}
                        className="text-[11px] font-semibold text-[var(--lobster-primary)] hover:underline cursor-pointer"
                      >
                        {wifiGuideCopied ? i18nService.t('recordingCardWifiModalPasswordCopied') : i18nService.t('recordingCardWifiModalCopyPasswordBtn')}
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              <div className="text-[11px] text-[#8b8b90] leading-relaxed">
                {i18nService.t('recordingCardWifiModalStep2')}
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-[#ebebee]">
                <button
                  type="button"
                  disabled={wifiConnecting}
                  onClick={handleCancelWifiSync}
                  className="px-3.5 py-1.5 text-[12px] font-medium rounded-[7px] border border-[#ebebee] text-[#505055] hover:border-[#c6c6cc] cursor-pointer"
                >
                  {i18nService.t('cancel')}
                </button>
                <button
                  type="button"
                  disabled={wifiConnecting}
                  onClick={handleConfirmWifiManual}
                  className="px-4 py-1.5 text-[12px] font-medium rounded-[7px] bg-[var(--lobster-primary)] hover:bg-[var(--lobster-primary-hover)] text-white shadow-xs cursor-pointer flex items-center gap-1.5"
                >
                  {wifiConnecting ? i18nService.t('recordingCardWifiModalManualWaiting') : i18nService.t('recordingCardWifiModalStartTransferBtn')}
                </button>
              </div>
            </div>
          )}
        </Modal>
      )}

      {/* 解除绑定确认弹窗 */}
      {showUnbindModal && (
        <Modal
          isOpen={true}
          onClose={() => setShowUnbindModal(false)}
          overlayClassName="fixed inset-0 z-[100] flex items-center justify-center bg-black/40 backdrop-blur-2xs"
          className="w-[340px] bg-white rounded-[14px] p-5 shadow-[0_20px_50px_rgba(0,0,0,0.18)] border border-[#ebebee]"
        >
          <h4 className="text-[14px] font-semibold text-[#1c1c1e] mb-2">{i18nService.t('recordingCardUnbindBtn')}</h4>
          <p className="text-[12px] text-[#8b8b90] leading-relaxed mb-4">
            {i18nService.t('recordingCardUnbindModalDesc')}
          </p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowUnbindModal(false)}
              className="text-[12px] px-3.5 py-1.5 rounded-[7px] border border-[#ebebee] hover:border-[#c6c6cc] text-[#505055]"
            >
              {i18nService.t('cancel')}
            </button>
            <button
              type="button"
              onClick={handleUnbind}
              className="text-[12px] font-medium px-4 py-1.5 rounded-[7px] bg-[#d4380d] hover:bg-[#b32b05] text-white"
            >
              {i18nService.t('confirm')}
            </button>
          </div>
        </Modal>
      )}

      {/* 删除录音卡文件二次确认弹窗 */}
      {deleteConfirmFile && (
        <Modal
          isOpen={true}
          onClose={() => !deletingFileName && setDeleteConfirmFile(null)}
          overlayClassName="fixed inset-0 z-[110] flex items-center justify-center bg-black/40 backdrop-blur-2xs"
          className="w-[380px] bg-white rounded-[14px] p-5 shadow-[0_20px_50px_rgba(0,0,0,0.18)] border border-[#ebebee]"
        >
          <div className="flex items-center gap-2.5 mb-2.5 text-[#dc2626]">
            <div className="w-8 h-8 rounded-[8px] bg-[#fff5f5] flex items-center justify-center text-base">
              ⚠️
            </div>
            <h4 className="text-[14.5px] font-semibold text-[#1c1c1e]">{i18nService.t('recordingCardDeleteHardwareModalTitle')}</h4>
          </div>
          <div className="text-[12.5px] text-[#505055] space-y-2 mb-4 leading-relaxed">
            <p>
              <span dangerouslySetInnerHTML={{ __html: i18nService.t('recordingCardDeleteHardwareModalDesc', { name: deleteConfirmFile.name }) }} />
            </p>
            <div className="p-2.5 rounded-[8px] bg-[#f4f4f6] text-[11.5px] text-[#8b8b90]">
              <span dangerouslySetInnerHTML={{ __html: i18nService.t('recordingCardDeleteHardwareModalNotice') }} />
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              disabled={Boolean(deletingFileName)}
              onClick={() => setDeleteConfirmFile(null)}
              className="text-[12px] px-3.5 py-1.5 rounded-[7px] border border-[#ebebee] hover:border-[#c6c6cc] text-[#505055] cursor-pointer disabled:opacity-50"
            >
              {i18nService.t('cancel')}
            </button>
            <button
              type="button"
              disabled={Boolean(deletingFileName)}
              onClick={() => handleDeleteCardFile(deleteConfirmFile)}
              className="text-[12px] font-medium px-4 py-1.5 rounded-[7px] bg-[#dc2626] hover:bg-[#b91c1c] text-white shadow-xs cursor-pointer disabled:opacity-50 flex items-center gap-1.5"
            >
              {deletingFileName ? i18nService.t('recordingCardDeleteHardwareDeletingBtn') : i18nService.t('confirm')}
            </button>
          </div>
        </Modal>
      )}
      {/* 蓝牙设备发现与选择弹窗 */}
      <BluetoothDevicePickerModal
        isOpen={showDevicePicker}
        onClose={handleCloseDevicePicker}
        onSelect={handleSelectDeviceFromPicker}
        discoveredDevices={discoveredDevices}
        boundMacs={boundMacs}
        connectingDeviceId={connectingPickerDeviceId}
      />
    </div>
  );
};
