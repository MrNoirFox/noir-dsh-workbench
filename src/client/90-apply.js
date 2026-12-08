    // ── 装配：一份分片里挂工作台入口、三个浮窗与两个会话桥 ──
    function apply(ctx) {
      ui.apply(ctx);
      workbench.apply(ctx);
      balancePanel.apply(ctx);
      notesPanel.apply(ctx);
      skillPanel.apply(ctx);
    }

    return { name: 'noir-dsh-workbench', inject: ['slots'], apply: apply };
  }
});
