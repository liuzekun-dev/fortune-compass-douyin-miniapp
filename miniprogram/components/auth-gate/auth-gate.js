/**
 * 手机号授权弹层（组件）
 * ------------------------------------------------------------
 * 用法：在页面 json 里注册后
 *   <auth-gate visible="{{showAuth}}" bind:success="onAuthSuccess" bind:close="onAuthClose" />
 *
 * 要点：
 *  - 抖音官方一键获取手机号必须用 <button open-type="getPhoneNumber">，
 *    bindgetphonenumber 回调里拿到 encryptedData / iv，交给后端解密
 *  - 组件内部自己完成「建立会话 → 提交授权 → 升级 token」全流程
 *  - 组件只抛事件，不关心业务
 */
const auth = require('../../utils/auth.js');

Component({
  properties: {
    visible: {
      type: Boolean,
      value: false
    },
    /** 底部按钮主文案 */
    actionText: {
      type: String,
      value: '授权并查看解析'
    }
  },

  data: {
    loading: false,
    error: '',
    agreed: true,
    phoneMask: ''
  },

  observers: {
    visible(v) {
      if (v) {
        this.setData({ error: '', loading: false });
        this.prepare();
      }
    }
  },

  methods: {
    /** 弹层打开时先把 token 拿到，减少用户点击后的等待 */
    prepare() {
      if (this._prepared) return;
      auth.ensureSession()
        .then(() => { this._prepared = true; })
        .catch((e) => {
          // 网络问题不阻塞，等用户点击时再试
          console.warn('[auth-gate] 预登录失败', e && e.message);
        });
    },

    noop() {},

    onAgreeChange() {
      this.setData({ agreed: !this.data.agreed, error: '' });
    },

    onOpenAgreement() {
      this.triggerEvent('openagreement');
    },

    onOpenPrivacy() {
      this.triggerEvent('openprivacy');
    },

    /** 用户点了「暂不授权」 */
    onCancel() {
      if (this.data.loading) return;
      this.triggerEvent('close');
    },

    /**
     * 微信/抖音通用：点按钮时若未勾选协议则拦截
     * 注意：button open-type 的授权弹窗无法从 JS 里阻止，
     * 所以未勾选协议时把按钮替换成普通按钮，用 JS 提示。
     */
    onGuardTap() {
      if (!this.data.agreed) {
        this.setData({ error: '请先勾选同意《用户协议》与《隐私政策》' });
      }
    },

    /** 官方授权回调 */
    async onGetPhoneNumber(e) {
      const detail = e && e.detail ? e.detail : {};

      if (!this.data.agreed) {
        this.setData({ error: '请先勾选同意《用户协议》与《隐私政策》' });
        return;
      }

      // 用户拒绝
      const errMsg = detail.errMsg || '';
      if (!detail.encryptedData && errMsg && (errMsg.indexOf('deny') >= 0 || errMsg.indexOf('cancel') >= 0)) {
        this.setData({ error: '你取消了授权，无法继续查看解析' });
        return;
      }

      this.setData({ loading: true, error: '' });

      try {
        // 保证有 token（可能预登录已成功，也可能需要现登）
        if (!auth.getToken()) {
          await auth.establishSession();
        }

        let res;
        try {
          res = await auth.verifyPhone(detail);
        } catch (err) {
          // token 过期 → 重新登录后重试一次
          if (err && (err.statusCode === 401 || err.code === 'SESSION_EXPIRED')) {
            await auth.establishSession();
            res = await auth.verifyPhone(detail);
          } else {
            throw err;
          }
        }

        this.setData({ loading: false, phoneMask: res.phoneMask || '' });
        this.triggerEvent('success', {
          phoneMask: res.phoneMask || '',
          verifiedAt: res.verifiedAt || Date.now()
        });
      } catch (err) {
        const msg = this.friendlyError(err);
        this.setData({ loading: false, error: msg });
      }
    },

    friendlyError(err) {
      if (!err) return '操作失败，请重试';
      if (err.code === 'NETWORK') return '网络异常，请检查网络后重试';
      if (err.code === 'USER_DENIED') return '你取消了手机号授权';
      if (err.code === 'DECRYPT_FAILED') return '手机号解析失败，请重试';
      if (err.code === 'RATE_LIMITED') return '操作过于频繁，请稍后再试';
      if (err.statusCode === 503) return '服务暂不可用，请稍后再试';
      return err.message || '操作失败，请重试';
    }
  }
});
