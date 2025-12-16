// 软件版本功能模块
const { BluetoothBase } = require('../base.js');

class SoftwareVersionModule extends BluetoothBase {
  constructor(config) {
    super();
    this.config = config;
  }

  // 获取软件版本
  async getSoftwareVersion() {
    console.log('获取软件版本，指令码: 0x27');
    return this.sendCommand(0x27);
  }

  // 解析软件版本响应
  parseSoftwareVersionData(payload) {
    console.log('📱 解析软件版本（BCD格式）', Array.from(payload));

    // 检查错误响应码：0xA7
    if (payload[0] === 0xA7) {
      console.error('❌ 软件版本获取失败 - 错误响应 0xA7');
      this.triggerCallback('softwareVersionError', { error: 'Command error', code: 0xA7 });
      return;
    }

    if (payload.length < 8) {
      console.error('❌ 软件版本响应数据太短');
      this.triggerCallback('softwareVersion', '解析失败：数据长度不足');
      return;
    }

    // 根据文档：0x27 AA BB CC DD EE FF GG 00 00 00 00 00 ID CRC
    // AA BB CC DD为软件版本号（BCD格式）
    // EE FF GG 为对应时间（BCD格式）
    const bcdMajor = payload[0] || 0;   // AA: 主版本号
    const bcdMinor = payload[1] || 0;   // BB: 次版本号
    const bcdPatch = payload[2] || 0;   // CC: 补丁版本号
    const bcdBuild = payload[3] || 0;   // DD: 构建版本号

    // 时间相关字段
    const bcdTime1 = payload[4] || 0;   // EE: 时间相关
    const bcdTime2 = payload[5] || 0;   // FF: 时间相关
    const bcdTime3 = payload[6] || 0;   // GG: 时间相关

    // BCD解析
    const major = this.parseBCD(bcdMajor);
    const minor = this.parseBCD(bcdMinor);
    const patch = this.parseBCD(bcdPatch);
    const build = this.parseBCD(bcdBuild);

    const time1 = this.parseBCD(bcdTime1);
    const time2 = this.parseBCD(bcdTime2);
    const time3 = this.parseBCD(bcdTime3);

    console.log('📱 BCD软件版本解析结果:', {
      version: {
        raw: [`0x${bcdMajor.toString(16)}`, `0x${bcdMinor.toString(16)}`, `0x${bcdPatch.toString(16)}`, `0x${bcdBuild.toString(16)}`],
        parsed: [major, minor, patch, build],
        result: `${major}.${minor}.${patch}${build > 0 ? '.' + build : ''}`
      },
      timeFields: {
        raw: [`0x${bcdTime1.toString(16)}`, `0x${bcdTime2.toString(16)}`, `0x${bcdTime3.toString(16)}`],
        parsed: [time1, time2, time3],
        timeDescription: time1 > 0 ? `${2000 + time1}年${time2}月${time3}日` : '无时间信息'
      }
    });

    // 验证版本号合理性
    const isValidVersion = this.isValidVersion(major, minor, patch, build);

    if (isValidVersion) {
      let softwareVersion = `${major}.${minor}.${patch}`;
      if (build > 0) {
        softwareVersion += `.${build}`;
      }

      // 构建版本时间信息
      let versionTime = '';
      if (time1 > 0 || time2 > 0 || time3 > 0) {
        const versionYear = 2000 + time1;
        versionTime = `${versionYear}年${time2.toString().padStart(2, '0')}月${time3.toString().padStart(2, '0')}日`;
        console.log('📱 软件版本时间:', versionTime);
      }

      console.log('✅ 软件版本解析成功:', softwareVersion);

      // 同时传递版本号和版本时间
      this.triggerCallback('softwareVersion', {
        version: softwareVersion,
        time: versionTime,
        rawTime: { time1, time2, time3 }
      });
    } else {
      console.error('❌ 软件版本号无效:', { major, minor, patch, build });
      this.triggerCallback('softwareVersionError', {
        error: '版本号无效',
        major, minor, patch, build,
        rawBCD: { major: bcdMajor, minor: bcdMinor, patch: bcdPatch, build: bcdBuild }
      });
    }
  }
}

module.exports = { SoftwareVersionModule };