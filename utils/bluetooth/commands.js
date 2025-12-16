// J2208命令定义文件
const COMMANDS = {
  // 查询指令
  GET_BATTERY: 0x13,           // 查询电量
  GET_HEART_RATE: 0x54,        // 查询历史心率数据
  SYNC_TIME: 0x41,             // 获取时间
  GET_DEVICE_INFO: 0x04,       // 读取手环基本参数
  GET_MAC_ADDRESS: 0x22,       // 读取MAC地址
  GET_SOFTWARE_VERSION: 0x27,  // 读取软件版本号

  // 健康测量控制
  HEALTH_MEASURE: 0x28,        // 健康测量控制

  // 设置指令
  SET_HEART_RATE_ALARM: 0x20,  // 心率报警设置
  SET_BLOOD_PRESSURE_ALARM: 0x21, // 血压报警设置
  SET_BLOOD_SUGAR_ALARM: 0x22,    // 血糖报警设置
  SET_LANGUAGE: 0x23,              // 语言设置
  SET_TIME_FORMAT: 0x24,           // 时间格式设置
  SET_UNIT: 0x25,                   // 单位设置

  // 通用指令
  APP_ACK: 0x01,               // APP确认
  DEVICE_ACK: 0x02,            // 设备确认
  REAL_TIME_UPLOAD: 0x03,      // 实时上传数据
};

const HEALTH_MEASURE_PARAM = {
  HRV: 0x01,                 // HRV测量
  HEART_RATE: 0x02,          // 心率测量
  BLOOD_OXYGEN: 0x03,        // 血氧测量
  TEMPERATURE: 0x04,         // 温度测量
  MEASURE_ON: 0x01,          // 开启测量
  MEASURE_OFF: 0x00          // 关闭测量
};

module.exports = { COMMANDS, HEALTH_MEASURE_PARAM };