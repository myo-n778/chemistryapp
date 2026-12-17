import { StudyHeader, StudyResult } from '../../StudyControls';
import { useAnswerFeedback } from '../../../utils/useAnswerFeedback';
import { correct as showCorrectFeedback } from '../../../utils/quizFeedback';
import { AiTutorPanel } from '../../ai/AiTutorPanel';
import { inorganicRangeKey, InorganicLearningSettings } from '../../../utils/inorganicUnits';
import { ChemicalText } from '../../ChemicalText';
import { learningChoiceVisuals } from '../../../utils/learningChoices';
import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { Category } from '../../CategorySelector';
import { InorganicReactionNew } from '../../../types/inorganic';
import { ScoreDisplay } from '../../shared/ScoreDisplay';
import { QuizSummary } from '../../shared/QuizSummary';
import { calculateScore, saveHighScore, getScoreHistory, ScoreHistoryEntry } from '../../../utils/scoreCalculator';
import { playFinishSound } from '../../../utils/soundManager';
import { generateDistractorsForTypeC, shuffleChoices } from '../../../utils/inorganicDistractorGeneratorNew';
import { InorganicExplanationPanel } from '../../InorganicExplanationPanel';
import { TeXRenderer } from '../../TeXRenderer';
import { ColorAnnotatedText } from '../../ColorAnnotatedText';
import { RenderMaybeTeX } from '../../RenderMaybeTeX';
import { playCorrect, playWrong } from '../../../utils/soundManager';
import { getActiveUser, generateUUID, saveSessionLog, saveQuestionLogsForSession, pushRecRowToSheetRec, QuestionLog, SessionLog, RecRow } from '../../../utils/sessionLogger';
import '../../Quiz.css';

/**
 * 問題文表示コンポーネント（化学式表示切り替え機能付き）
 */
const QuestionDisplay: React.FC<{ text: string; tex?: string; label?: string }> = ({ text, tex }) => {
  const [showTeX, setShowTeX] = useState(false);

  if (!tex) {
    return <div className="inorganic-question-display"><RenderMaybeTeX value={text} displayMode={true} /></div>;
  }

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: '8px' }}>
        <button
          onClick={() => setShowTeX(!showTeX)}
          style={{
            padding: '4px 8px',
            fontSize: '0.8rem',
            backgroundColor: showTeX ? '#4a5568' : '#2d3748',
            color: '#e0e0e0',
            border: '1px solid #4a5568',
            borderRadius: '4px',
            cursor: 'pointer',
          }}
        >
          {showTeX ? '通常表示' : '化学式表示'}
        </button>
      </div>
      <div className="inorganic-question-display">
      {showTeX ? (
        <TeXRenderer equation={tex} displayMode={true} />
      ) : (
        <RenderMaybeTeX value={text} displayMode={true} />
      )}
      </div>
    </div>
  );
};

// Reuse the reaction conditions, without the instructions to identify
// products in A. Match both source strings so future edits are preserved.
function observationContext({ a_context: context, c_prompt: prompt }: InorganicReactionNew) {
  if (!context || !prompt) return context;
  return observationNotes.find(([original, question]) => original === context && question === prompt)?.[2] ?? context;
}

const observationNotes = [
  // inorg-033
  ['硫黄を燃焼させる。主に生じる物質を考える。',
    '硫黄の燃焼時の炎の色はどれか。', '硫黄を燃焼させる。'],
  // inorg-048
  ['アンモニア水を十分に加える。銀を含む生成物を答える。',
    '指定した試薬を十分過剰に加えたとき、沈殿はどう変化するか。', 'アンモニア水を十分に加える。'],
  // inorg-049
  ['アンモニア水を過剰に加える。銅を含む生成物を答える。',
    'アンモニアを十分過剰に加えたあとの見た目はどれか。', 'アンモニア水を過剰に加える。'],
  // inorg-065
  ['水を含まない溶融状態で電気分解する。両極の生成物を考える。',
    '指定した反応で発生する気体の色はどれか。', '水を含まない溶融状態で電気分解する。'],
  // inorg-068
  ['十分な濃度のCuSO4水溶液を不活性電極で電気分解する。開始直後に析出する物質と発生する気体を考える。',
    'この反応で発生する気体の性質はどれか。金属の析出とは分けて考える。', '十分な濃度のCuSO4水溶液を不活性電極で電気分解する。開始直後を考える。'],
  // inorg-073
  ['硫酸酸性で、過マンガン酸イオンを過剰の鉄(Ⅱ)イオンと反応させる。反応で新たに生じる金属イオンに注目する。',
    '十分な酸性でFe2+と反応するとき、過マンガン酸イオン由来の色はどう変わるか。', '硫酸酸性で、過マンガン酸イオンを過剰の鉄(Ⅱ)イオンと反応させる。'],
  // inorg-079
  ['二クロム酸イオンと水の平衡に塩基を加える。増えるクロムの化学種に注目する。',
    '二クロム酸イオンを含む水溶液に塩基を加えると、どのように変化するか。', '二クロム酸イオンと水の平衡に塩基を加える。'],
  // inorg-083
  ['銅(Ⅱ)イオンを含む水溶液にアンモニア水を少量ずつ、最後には過剰になるまで加える。',
    'アンモニア水を少量加えたときから、過剰に加えたあとまでの変化はどれか。', ''],
  // inorg-086
  ['水酸化物イオンが過剰なとき、溶液中のアルミニウムを含む主な化学種を考える。',
    '指定した試薬を十分過剰に加えたとき、沈殿はどう変化するか。', '水酸化物イオンを過剰に加える。'],
] as const;

interface TypeCQuizProps {
  reactions: InorganicReactionNew[];
  choicePool?: InorganicReactionNew[];
  category: Category;
  onBack: () => void;
  isShuffleMode?: boolean;
  quizSettings?: InorganicLearningSettings & { orderMode?: 'sequential' | 'shuffle'; questionCountMode?: 'all' | 'batch-10' | 'batch-20' | 'batch-40'; startIndex?: number; allQuestionCount?: number | null };
  totalCount?: number;
  onNextRange?: () => void;
}

/**
 * タイプC：反応式 → 観察
 * 出題：A列（反応式）
 * 解答：E列（観察事項）を4択から選ぶ
 */
export const TypeCQuiz: React.FC<TypeCQuizProps> = ({
  reactions,
  choicePool = reactions,
  category,
  onBack,
  isShuffleMode = false,
  quizSettings,
  totalCount: _totalCount = 0,
  onNextRange,
}) => {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [selectedAnswer, setSelectedAnswer] = useState<number | null>(null);
  const [showResult, setShowResult] = useState(false);
  const { acceptAnswer, resetAnswerFeedback } = useAnswerFeedback();
  const [score, setScore] = useState(0);
  const [totalAnswered, setTotalAnswered] = useState(0);
  const [isFinished, setIsFinished] = useState(false);
  const [pointScore, setPointScore] = useState(0);
  const [questionStartTime, setQuestionStartTime] = useState<number>(Date.now());
  const [lastQuestionId, setLastQuestionId] = useState<string | null>(null);
  const [consecutiveCount, setConsecutiveCount] = useState(0);
  const isProcessingRef = useRef(false);
  const questionLogsRef = useRef<QuestionLog[]>([]); // セッション内の問題ログ

  // 出題範囲と並び順はAppで確定済み。二重sliceをしない。
  const filteredReactions = reactions;

  const actualAvailableQuestions = filteredReactions.length;
  const expectedQuestions = useMemo(() => {
    if (quizSettings?.questionCountMode === 'all') {
      return quizSettings.allQuestionCount ?? actualAvailableQuestions;
    } else if (quizSettings?.questionCountMode === 'batch-10') {
      return Math.min(10, actualAvailableQuestions);
    } else if (quizSettings?.questionCountMode === 'batch-20') {
      return Math.min(20, actualAvailableQuestions);
    } else if (quizSettings?.questionCountMode === 'batch-40') {
      return Math.min(40, actualAvailableQuestions);
    }
    return actualAvailableQuestions;
  }, [quizSettings, actualAvailableQuestions]);

  const maxQuestions = Math.min(expectedQuestions, actualAvailableQuestions);
  const currentReaction = filteredReactions[currentIndex];

  // 選択肢を生成
  const choices = useMemo(() => {
    if (!currentReaction) return { choices: [], correctIndex: 0 };

    const correctAnswer = currentReaction.observations;
    const distractors = generateDistractorsForTypeC(currentReaction, choicePool, 3);
    return shuffleChoices(correctAnswer, distractors);
  }, [currentReaction, choicePool]);

  useEffect(() => {
    if (quizSettings?.startIndex !== undefined) {
      questionLogsRef.current = [];
      setCurrentIndex(0);
      setSelectedAnswer(null);
      resetAnswerFeedback();
      setShowResult(false);
      setScore(0);
      setTotalAnswered(0);
      setPointScore(0);
      setIsFinished(false);
      setQuestionStartTime(Date.now());
      setLastQuestionId(null);
      setConsecutiveCount(0);
    }
  }, [quizSettings?.startIndex]);

  const handleNext = useCallback(() => {
    if (isProcessingRef.current) return;
    isProcessingRef.current = true;
    const getModeAndRangeKey = () => {
      const mode = `inorganic-type-c-${category}`;
      const rangeKey = inorganicRangeKey(quizSettings);
      return { mode, rangeKey };
    };
    if (totalAnswered >= maxQuestions) {
      const { mode, rangeKey } = getModeAndRangeKey();
      saveHighScore(pointScore, score, totalAnswered, mode, rangeKey);
      
      // セッションログを保存
      const activeUser = getActiveUser();
      if (!activeUser) {
        console.error('Active user not found');
        return;
      }
      
      const sessionId = generateUUID();
      const now = Date.now();
      const dateStr = new Date(now).toISOString().split('T')[0];
      const sessionLog: SessionLog = {
        sessionId,
        userKey: activeUser.userKey,
        mode,
        category: 'inorganic',
        rangeKey,
        correctCount: score,
        totalCount: totalAnswered,
        pointScore,
        timestamp: now,
        date: dateStr,
      };
      saveSessionLog(sessionLog);
      saveQuestionLogsForSession(sessionId, questionLogsRef.current);
      
      const recRow: RecRow = {
        userKey: activeUser.userKey,
        displayName: activeUser.displayName,
        mode,
        category: 'inorganic',
        rangeKey,
        correctCount: score,
        totalCount: totalAnswered,
        pointScore,
        accuracy: totalAnswered > 0 ? score / totalAnswered : 0,
        date: dateStr,
        timestamp: now,
        isPublic: activeUser.isPublic,
      };
      pushRecRowToSheetRec(recRow, 'inorganic').catch(err => console.warn('Failed to push rec row:', err));
      
      setIsFinished(true);
    } else if (currentIndex < filteredReactions.length - 1) {
      setCurrentIndex(prev => prev + 1);
      setSelectedAnswer(null);
      resetAnswerFeedback();
      setShowResult(false);
      setQuestionStartTime(Date.now());
      const nextReaction = filteredReactions[currentIndex + 1];
      if (nextReaction && nextReaction.id !== lastQuestionId) {
        setConsecutiveCount(0);
      }
    } else {
      const { mode, rangeKey } = getModeAndRangeKey();
      saveHighScore(pointScore, score, totalAnswered, mode, rangeKey);
      
      // セッションログを保存
      const activeUser = getActiveUser();
      if (!activeUser) {
        console.error('Active user not found');
        return;
      }
      
      const sessionId = generateUUID();
      const now = Date.now();
      const dateStr = new Date(now).toISOString().split('T')[0];
      const sessionLog: SessionLog = {
        sessionId,
        userKey: activeUser.userKey,
        mode,
        category: 'inorganic',
        rangeKey,
        correctCount: score,
        totalCount: totalAnswered,
        pointScore,
        timestamp: now,
        date: dateStr,
      };
      saveSessionLog(sessionLog);
      saveQuestionLogsForSession(sessionId, questionLogsRef.current);
      
      const recRow: RecRow = {
        userKey: activeUser.userKey,
        displayName: activeUser.displayName,
        mode,
        category: 'inorganic',
        rangeKey,
        correctCount: score,
        totalCount: totalAnswered,
        pointScore,
        accuracy: totalAnswered > 0 ? score / totalAnswered : 0,
        date: dateStr,
        timestamp: now,
        isPublic: activeUser.isPublic,
      };
      pushRecRowToSheetRec(recRow, 'inorganic').catch(err => console.warn('Failed to push rec row:', err));
      
      setIsFinished(true);
    }
    setTimeout(() => {
      isProcessingRef.current = false;
    }, 300);
  }, [totalAnswered, maxQuestions, currentIndex, filteredReactions.length, lastQuestionId, pointScore, score, quizSettings, category]);

  const handleAnswer = (selectedOption: number) => {
    if (isProcessingRef.current) return;
    if (showResult) return;
    if (!acceptAnswer()) return;
    isProcessingRef.current = true;
    setSelectedAnswer(selectedOption);
    setShowResult(true);
    const isCorrect = selectedOption === choices.correctIndex;
    
    // 効果音を再生
    if (isCorrect) {
      showCorrectFeedback(false);
      playCorrect();
    } else {
      playWrong();
    }
    
    const currentQuestionKey = currentReaction?.id;
    if (!currentQuestionKey) {
      setTimeout(() => {
        isProcessingRef.current = false;
      }, 100);
      return;
    }
    const elapsedSeconds = (Date.now() - questionStartTime) / 1000;
    let newConsecutiveCount = 0;
    if (isCorrect && lastQuestionId === currentQuestionKey) {
      newConsecutiveCount = consecutiveCount + 1;
      setConsecutiveCount(newConsecutiveCount);
      setLastQuestionId(currentQuestionKey);
    } else if (isCorrect) {
      newConsecutiveCount = 1;
      setConsecutiveCount(1);
      setLastQuestionId(currentQuestionKey);
    } else {
      setConsecutiveCount(0);
      setLastQuestionId(null);
    }
    if (isCorrect) {
      const points = calculateScore(true, elapsedSeconds, newConsecutiveCount, isShuffleMode);
      setPointScore(prev => prev + points);
      setScore(prev => prev + 1);
    }
    setTotalAnswered(prev => prev + 1);

    // 問題ログを追加
    const getModeAndRangeKey = () => {
      const mode = `inorganic-type-c-${category}`;
      const rangeKey = inorganicRangeKey(quizSettings);
      return { mode, rangeKey };
    };
    const { mode, rangeKey } = getModeAndRangeKey();
    const questionLog: QuestionLog = {
      questionId: `${mode}|${rangeKey}|${questionLogsRef.current.length}`,
      isCorrect,
      sourceQuestionId: currentReaction.id,
      selectedChoice: choices.choices[selectedOption],
      correctChoice: choices.choices[choices.correctIndex],
      presentedChoices: choices.choices,
      timestamp: Date.now(),
      mode,
      category: 'inorganic',
    };
    questionLogsRef.current.push(questionLog);

    setTimeout(() => {
      isProcessingRef.current = false;
    }, 100);
  };

  // 結果画面が表示された時にfinish音声を再生
  useEffect(() => {
    if (isFinished && totalAnswered > 0) {
      console.log('[TypeCQuiz] isFinished changed to true, playing finish sound');
      const getModeAndRangeKey = () => {
        const mode = `inorganic-type-c-${category}`;
        const rangeKey = inorganicRangeKey(quizSettings);
        return { mode, rangeKey };
      };
      
      // 最高記録情報を取得（既に保存済み）
      const { mode, rangeKey } = getModeAndRangeKey();
      const history = mode && rangeKey ? getScoreHistory(mode, rangeKey) : getScoreHistory();
      const topScore = history.length > 0 ? history[0].score : 0;
      const isNewRecord = pointScore > topScore;
      const today = new Date().toISOString().split('T')[0];
      const top5 = history.slice(0, 5);
      const isRankIn = top5.some((entry: ScoreHistoryEntry) => {
        const entryDate = new Date(entry.date).toISOString().split('T')[0];
        return entry.score === pointScore && 
               entry.correctCount === score && 
               entry.totalCount === totalAnswered &&
               entryDate === today;
      });
      
      // finish音声を再生
      const percentage = Math.round((score / totalAnswered) * 100);
      console.log(`[TypeCQuiz] Result: score=${score}/${totalAnswered} (${percentage}%), isNewRecord=${isNewRecord}, isRankIn=${isRankIn}`);
      if (isNewRecord) {
        console.log('[TypeCQuiz] Playing finish sound: type 3 (最高記録更新)');
        playFinishSound(3); // 最高記録更新
      } else if (isRankIn) {
        console.log('[TypeCQuiz] Playing finish sound: type 2 (ランクイン)');
        playFinishSound(2); // ランクイン
      } else if (percentage === 100) {
        console.log('[TypeCQuiz] Playing finish sound: type 5 (満点)');
        playFinishSound(5); // 満点で記録更新でない
      } else if (percentage >= 60) {
        console.log('[TypeCQuiz] Playing finish sound: type 1 (60%以上)');
        playFinishSound(1); // 60%以上
      } else {
        console.log('[TypeCQuiz] Playing finish sound: type 4 (60%未満)');
        playFinishSound(4); // 60%未満
      }
    }
  }, [isFinished, totalAnswered, score, pointScore, category, quizSettings]);

  // すべてのhooksを先に実行した後、return分岐を最後にまとめる
  if (!currentReaction && !isFinished) {
    console.error('[TypeCQuiz] Error: currentReaction is null', {
      currentIndex,
      filteredReactionsLength: filteredReactions.length,
      reactionsLength: reactions.length,
      quizSettings,
      actualAvailableQuestions,
      expectedQuestions,
      maxQuestions
    });
    return null; // App.tsxで既にエラーチェック済みなので、ここではnullを返す
  }

  if (isFinished) {
    const mode = `inorganic-type-c-${category}`;
    const rangeKey = inorganicRangeKey(quizSettings);

    return (
      <div className="quiz-container">
        <div className="quiz-header"><h1>Inorganic Chemistry Drill - Type C</h1></div>
        <QuizSummary
          score={score}
          total={totalAnswered}
          pointScore={pointScore}
          onRestart={() => {
            setCurrentIndex(0);
            setSelectedAnswer(null);
            resetAnswerFeedback();
      setShowResult(false);
            setScore(0);
            setTotalAnswered(0);
            setPointScore(0);
            setIsFinished(false);
            setQuestionStartTime(Date.now());
            setLastQuestionId(null);
            setConsecutiveCount(0);
            questionLogsRef.current = []; // 問題ログをリセット
          }}
          onBack={onBack}
          onNext={onNextRange}
          nextLabel={quizSettings?.learningMode ? "次の単元へ" : undefined}
          mode={mode}
          rangeKey={rangeKey}
        />
      </div>
    );
  }

  const isCorrect = selectedAnswer !== null && selectedAnswer === choices.correctIndex;
  const context = observationContext(currentReaction);

  return (
    <div className="quiz-container study" data-quiz="c">
      <StudyHeader title="無機化学Drill C" current={currentIndex + 1} total={maxQuestions}
        onBack={onBack}
        score={<ScoreDisplay score={score} totalAnswered={totalAnswered} pointScore={pointScore}
          showPoints mode={`inorganic-type-c-${category}`} rangeKey={inorganicRangeKey(quizSettings)} />} />
      <div className="quiz-content study-board">
        <div className="question-area">
          <h2 className="question-title" style={{ fontSize: 'clamp(1.1rem, 2.2vw, 1.5rem)', lineHeight: 1.5 }}><ChemicalText text={currentReaction.c_prompt || 'この反応で観察される現象は？'} /></h2>
          <div className="question-text">
            {context && <p className="question-context"><ChemicalText text={context} /></p>}
            <QuestionDisplay
              text={currentReaction.reactants}
              tex={currentReaction.reactants_tex}
              label="反応式"
            />
          </div>
        </div>
        <div className="options-container reaction-options-grid">
          {choices.choices.map((choice, index) => {
            const isSelected = selectedAnswer === index;
            const isCorrectChoice = index === choices.correctIndex;
            const showCorrect = showResult && isCorrectChoice;
            const showIncorrect = showResult && isSelected && !isCorrectChoice;

            return (
              <button
                key={index}
                className={`option-button ${showCorrect ? 'correct' : ''} ${showIncorrect ? 'incorrect' : ''} ${isSelected ? 'selected' : ''}`}
                onClick={() => handleAnswer(index)}
                disabled={showResult}
                style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}
              >
                <div style={{ flex: 1, textAlign: 'left' }}>
                  <ColorAnnotatedText text={choice} cues={learningChoiceVisuals(choice, currentReaction.visual_timing, showResult)} />
                </div>
                {showCorrect && <span className="result-icon" style={{ marginLeft: '8px' }}>✓</span>}
                {showIncorrect && <span className="result-icon" style={{ marginLeft: '8px' }}>✗</span>}
              </button>
            );
          })}
        </div>
        {showResult && (
          <StudyResult correct={isCorrect} next={handleNext} inorganic>
            <AiTutorPanel question={{ id: currentReaction.id, mode: "inorganic-type-c", category, prompt: `${currentReaction.reactants} ${currentReaction.conditions} ${currentReaction.c_prompt || '観察される現象は？'}`, correct: currentReaction.observations, selected: selectedAnswer === null ? "" : choices.choices[selectedAnswer], explanation: currentReaction.learning_point || currentReaction.explanation }} />
            <InorganicExplanationPanel reaction={currentReaction} mode="c" selectedAnswer={selectedAnswer === null ? undefined : choices.choices[selectedAnswer]} correctAnswer={currentReaction.observations} />
          </StudyResult>
        )}
      </div>
    </div>
  );
};
