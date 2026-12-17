import { completedEquation } from '../utils/studyQuestions';
import { ChoiceDisplay } from './ChoiceDisplay';
import { LearningPoint } from './LearningPoint';
import React, { useId } from 'react';
import { InorganicReactionNew } from '../types/inorganic';
import { TeXRenderer } from './TeXRenderer';
import { InorganicObservationDisplay } from './InorganicObservationDisplay';
import { RenderMaybeTeX } from './RenderMaybeTeX';
import './InorganicExplanationPanel.css';
import { ColorAnnotatedText } from './ColorAnnotatedText';
import { colorCuesFor } from '../utils/inorganicColors';

interface InorganicExplanationPanelProps {
  reaction: InorganicReactionNew;
  correctAnswer?: string;
  className?: string;
  selectedAnswer?: string;
  mode?: 'a' | 'b' | 'c';
}

/**
 * 無機化学の解説表示パネル（共通コンポーネント）
 * 1. 反応式（A列）
 * 2. 要点カード（G列：反応前要約、H列：生成要約）
 * 3. 観察事項（E列）を視覚表現付きで表示
 * 4. 解説本文（F列）
 */
export const InorganicExplanationPanel: React.FC<InorganicExplanationPanelProps> = ({
  reaction,
  correctAnswer,
  className = '', selectedAnswer, mode = 'a',
}) => {
  const [showEquationTeX, setShowEquationTeX] = React.useState(false);
  const [expanded, setExpanded] = React.useState(false);
  const detailId = useId();

  return (
    <div className={`inorganic-explanation-panel ${className}`}>
      <LearningPoint
        point={reaction.learning_point}
        reason={reaction[`${mode}_distractors`]?.find(choice => choice.text === selectedAnswer)?.reason}
        extra={<button type="button" className="equation-toggle" aria-expanded={expanded}
          aria-controls={detailId} aria-label="反応式・解説" onClick={() => setExpanded(value => !value)}>
          反応式<span aria-hidden="true">{expanded ? ' −' : ' ＋'}</span>
        </button>}
      />
      <section id={detailId} className="inorganic-detail" hidden={!expanded} aria-label="反応式・解説">
        {correctAnswer && <p><strong>正解　</strong>{mode === 'b'
          ? <ChoiceDisplay text={correctAnswer} />
          : <ColorAnnotatedText text={correctAnswer} cues={colorCuesFor(reaction, mode === 'a' ? 'products' : 'observations', true)} />}
        </p>}
        {/* 1. 反応式と要点を横並び */}
        <div className="explanation-row">
          {/* 反応式（A列） */}
          <div className="explanation-section explanation-equation">
            <div className="explanation-section-header-inline">
              <h3 className="explanation-section-title">反応式</h3>
              {reaction.equation_tex && (
                <button
                  className="tex-toggle-button"
                  onClick={() => setShowEquationTeX(!showEquationTeX)}
                >
                  {showEquationTeX ? '通常表示' : '化学式表示'}
                </button>
              )}
              <div className="explanation-content-inline">
                {showEquationTeX && reaction.equation_tex ? (
                  <TeXRenderer
                    equation={completedEquation(reaction.equation_tex, reaction.conditions)}
                    displayMode={true}
                  />
                ) : (
                  <RenderMaybeTeX value={completedEquation(reaction.equation, reaction.conditions)} displayMode={true} />
                )}
              </div>
            </div>
          </div>

          {/* 2. 要点カード（G列：反応前要約、H列：生成要約） */}
          {(reaction.reactants_summary || reaction.products_summary) && (
            <div className="explanation-section explanation-summary">
              <h3 className="explanation-section-title">要点</h3>
              <div className="explanation-summary-cards">
                {reaction.reactants_summary && (
                  <div className="summary-card summary-reactants">
                    <div className="summary-card-label">反応前</div>
                    <div className="summary-card-content">
                      <ColorAnnotatedText text={reaction.reactants_summary} cues={colorCuesFor(reaction, 'reactants', true)} />
                    </div>
                  </div>
                )}
                {reaction.products_summary && (
                  <div className="summary-card summary-products">
                    <div className="summary-card-label">生成</div>
                    <div className="summary-card-content">
                      <ColorAnnotatedText text={reaction.products_summary} cues={colorCuesFor(reaction, 'products', true)} />
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* 3. 観察事項（E列）を視覚表現付きで表示 */}
        {reaction.observations && (
          <div className="explanation-section explanation-observations">
            <div className="explanation-section-header">
              <h3 className="explanation-section-title">観察事項</h3>
            </div>
            <div className="explanation-content">
              <InorganicObservationDisplay observation={reaction.observations} colorCues={colorCuesFor(reaction, 'observations', true)} />
            </div>
          </div>
        )}

        {/* 4. 解説本文（F列） */}
        {reaction.explanation && reaction.explanation !== reaction.learning_point && (
          <div className="explanation-section explanation-text">
            <div className="explanation-section-header">
              <h3 className="explanation-section-title">解説</h3>
            </div>
            <div className="explanation-content">
              <ColorAnnotatedText text={reaction.explanation} cues={['reactants', 'products', 'observations'].map(target => colorCuesFor(reaction, target as 'reactants' | 'products' | 'observations', true)).join(';')} />
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
