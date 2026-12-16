import React from 'react';
import { UserStatsPanel } from './UserStatsPanel';
import { PublicRankingPanel } from './PublicRankingPanel';
import { clearActiveUser, clearRecDataCache } from '../utils/sessionLogger';
import { ThemeIcon } from './ThemeIcon';
import './CategorySelector.css';

export type Category = 'organic' | 'inorganic';

interface CategorySelectorProps {
  onSelectCategory: (category: Category) => void;
}

export const CategorySelector: React.FC<CategorySelectorProps> = ({ onSelectCategory }) => {
  const handleLogout = () => {
    clearActiveUser();
    clearRecDataCache();
    window.location.reload();
  };

  return (
    <div className="category-selector">
      <div className="category-selector-header">
        <button className="logout-button" onClick={handleLogout} title="ユーザー切替">
          <ThemeIcon name="user" />ユーザー切替
        </button>
        <div><h1>Chemistry Drill</h1></div>
      </div>

      <div className="category-grid">
        {([
          ['organic', '有機化学', '構造式・名称・反応・実験'],
          ['inorganic', '無機化学', '反応式・生成物・観察事項'],
        ] as const).map(([id, name, subtitle], index) => (
          <button key={id} className="category-button" data-subject={id}
            onClick={() => onSelectCategory(id)}>
            <span className="subject-number" aria-hidden="true">0{index + 1}</span>
            <span className="subject-art" aria-hidden="true" />
            <div className="category-title">{name}</div>
            <p className="category-subtitle">{subtitle}</p>
            <span className="subject-arrow" aria-hidden="true"><ThemeIcon name="arrow" /></span>
          </button>
        ))}
      </div>
      <details className="learning-records">
        <summary><ThemeIcon name="records" />学習記録・ランキングを見る<ThemeIcon name="down" /></summary>
      {/* 成績表示パネル（mode指定なし = 最新） */}
      <UserStatsPanel />

      {/* 公開ランキング（mode指定なし = 全カテゴリ） */}
      <PublicRankingPanel />

      </details>
    </div>
  );
};
