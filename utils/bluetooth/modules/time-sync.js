// 时间同步功能模块
const { BluetoothBase } = require('../base.js');

class TimeSyncModule extends BluetoothBase {
  constructor(config) {
    super();
    this.config = config;
  }

  // 获取设备时间
  async syncTime() {
    console.log('🕐 同步时间，指令码: 0x41');

    // 根据J2208文档：命令格式 0x41 00 00 00 00 00 00 00 00 00 00 00 00 00 00 CRC
    return this.sendCommand(0x41, new Uint8Array(13).fill(0x00));
  }

  // 解析时间同步响应
  parseTimeSyncResponse(payload) {
    console.log('📅 解析时间同步响应（BCD格式）', Array.from(payload));

    // 检查错误响应码：0xC1
    if (payload[0] === 0xC1) {
      console.error('❌ 时间同步失败 - 错误响应 0xC1');
      this.triggerCallback('timeSync', { success: false, error: 'Command error', code: 0xC1 });
      return;
    }

    if (payload.length < 7) {
      console.error('❌ 时间同步响应数据太短');
      this.triggerCallback('timeSync', { success: false, error: '数据长度不足' });
      return;
    }

    // 根据文档：0x41 AA BB CC DD EE FF WW GG HH II JJ KK LL 00 00 CRC
    const bcdYear = payload[0] || 0;      // AA: 年
    const bcdMonth = payload[1] || 0;     // BB: 月
    const bcdDay = payload[2] || 0;       // CC: 日
    const bcdHour = payload[3] || 0;      // DD: 小时
    const bcdMinute = payload[4] || 0;    // EE: 分钟
    const bcdSecond = payload[5] || 0;    // FF: 秒

    // BCD解析
    const year = this.parseBCD(bcdYear);
    const month = this.parseBCD(bcdMonth);
    const day = this.parseBCD(bcdDay);
    const hour = this.parseBCD(bcdHour);
    const minute = this.parseBCD(bcdMinute);
    const second = this.parseBCD(bcdSecond);

    console.log('📅 BCD时间解析结果:', {
      time: {
        raw: [`0x${bcdYear.toString(16)}`, `0x${bcdMonth.toString(16)}`, `0x${bcdDay.toString(16)}`, `0x${bcdHour.toString(16)}`, `0x${bcdMinute.toString(16)}`, `0x${bcdSecond.toString(16)}`],
        parsed: [year, month, day, hour, minute, second],
        result: `${2000 + year}-${month.toString().padStart(2, '0')}-${day.toString().padStart(2, '0')} ${hour.toString().padStart(2, '0')}:${minute.toString().padStart(2, '0')}:${second.toString().padStart(2, '0')}`
      }
    });

    // 验证时间合理性
    const isValidTime = this.isTimeValid(year, month, day, hour, minute, second);

    if (isValidTime) {
      const fullYear = 2000 + year;
      const timestamp = `${fullYear}-${month.toString().padStart(2, '0')}-${day.toString().padStart(2, '0')} ${hour.toString().padStart(2, '0')}:${minute.toString().padStart(2, '0')}:${second.toString().padStart(2, '0')}`;
      console.log('✅ 时间同步成功（BCD格式）:', timestamp);

      const timeData = {
        success: true,
        timestamp: timestamp,
        year: fullYear,
        month: month,
        day: day,
        hour: hour,
        minute: minute,
        second: second,
        rawBCD: { year: bcdYear, month: bcdMonth, day: bcdDay, hour: bcdHour, minute: bcdMinute, second: bcdSecond }
      };

      this.triggerCallback('timeSync', timeData);
    } else {
      console.error('❌ 时间数据无效:', { year, month, day, hour, minute, second });
      this.triggerCallback('timeSync', {
        success: false,
        error: '时间数据无效',
        year, month, day, hour, minute, second
      });
    }
  }
}

module.exports = { TimeSyncModule };