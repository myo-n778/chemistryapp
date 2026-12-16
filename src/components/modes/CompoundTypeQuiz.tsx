import { classificationLabel, polymerQuestion } from '../../utils/studyQuestions';
import { typeReason } from '../../utils/compoundHints';
import { StudyHeader, StudyResult, StudyBoard } from '../StudyControls';
import { FigureViewer } from '../FigureViewer';
import { useAnswerFeedback } from '../../utils/useAnswerFeedback';
import { correct as showCorrectFeedback } from '../../utils/quizFeedback';
import { AiTutorPanel } from '../ai/AiTutorPanel';
import { shuffleLearning } from '../../utils/learningChoices';
import { LearningPoint } from '../LearningPoint';
import React, { useState, useEffect, useMemo, useRef } from 'react';
import { Compound } from '../../types';
import { Category } from '../CategorySelector';
import { StructureViewer } from '../StructureViewer';
import { ScoreDisplay } from '../shared/ScoreDisplay';
import { QuizSummary } from '../shared/QuizSummary';
import { calculateScore, saveHighScore, getRangeKey, getScoreHistory, ScoreHistoryEntry } from '../../utils/scoreCalculator';
import { playCorrect, playWrong, playFinishSound } from '../../utils/soundManager';
import { getActiveUser, generateUUID, saveSessionLog, saveQuestionLogsForSession, pushRecRowToSheetRec, QuestionLog, SessionLog, RecRow } from '../../utils/sessionLogger';
import '../Quiz.css';

interface CompoundTypeQuizProps {
  compounds: Compound[];
  allCompounds: Compound[];
  category: Category;
  onBack: () => void;
  isShuffleMode?: boolean;
  quizSettings?: { orderMode?: 'sequential' | 'shuffle'; questionCountMode?: 'all' | 'batch-10' | 'batch-20' | 'batch-40'; startIndex?: number; allQuestionCount?: number | null };
  totalCount?: number;
  onNextRange?: () => void;
}

// 分類の階層を勝手に統合しない。糖・アミノ酸は高分子、エステルは油脂とは限らない。
export const normalizeType = (type: string | undefined): string => type === '芳香族（キノン）' ? 'キノン' : (type || '').trim();
export const typeDistractors = (type: string): string[] => {
  const polymer = polymerQuestion(type);
  if (polymer) return polymer.alternatives;
  if (/キノン/.test(type)) return ['芳香族炭化水素', 'フェノール類', '芳香族カルボン酸'];
  if (/糖/.test(type) && !/由来/.test(type)) return ['単糖', '二糖', '多糖'].filter(x => x !== type);
  if (/高分子/.test(type)) return ['合成高分子', '天然高分子', '単糖', '二糖'].filter(x => x !== type);
  if (/アミノ酸/.test(type)) return ['アミン（カルボキシ基なし）', 'カルボン酸（アミノ基なし）', 'エステル'];
  if (/フェノールの塩/.test(type)) return ['フェノール類（遊離形）', '芳香族アミン', '芳香族炭化水素'];
  if (/フェノール/.test(type)) return ['芳香族アルコール（環に直接OHは結合しない）', '芳香族アミン', '芳香族エーテル'];
  if (/カルボン酸|脂肪酸/.test(type)) return ['アルデヒド', 'ケトン', 'エステル'];
  if (/アルデヒド/.test(type)) return ['ケトン', 'カルボン酸', 'アルコール'];
  if (/アルコール/.test(type)) return ['エーテル', 'ケトン', 'エステル'];
  if (/ハロゲン/.test(type)) return ['アルコール', 'アミン', 'ニトリル'];
  if (/ニトロ/.test(type)) return ['芳香族アミン', '芳香族アルデヒド', 'ハロゲン化芳香族'];
  if (/アミン/.test(type)) return ['アミド', 'ニトリル', 'ニトロ化合物'];
  if (/芳香族/.test(type)) return ['飽和鎖式炭化水素', '脂肪族アルコール', '脂肪族ケトン'];
  const alternatives: Record<string, string[]> = {
    'エノール': ['エーテル', 'アルデヒド', 'ケトン'],
    'アルカン': ['アルケン', 'アルキン', '芳香族炭化水素'],
    'アルケン': ['アルカン', 'アルキン', '芳香族炭化水素'],
    'アルキン': ['アルカン', 'アルケン', '芳香族炭化水素'],
    'ケトン': ['アルデヒド', 'カルボン酸', 'アルコール'],
    'エーテル': ['アルコール', 'エステル', 'ケトン'],
    'エステル': ['エーテル', 'カルボン酸', 'アミド'],
    'アミド': ['アミン', 'ニトリル', 'エステル'],
    'ニトリル': ['アミン', 'アミド', 'アルキン'],
  };
  if (!alternatives[type]) throw new Error(`分類「${type}」の選択肢が未設定です。`);
  return alternatives[type];
};

export const CompoundTypeQuiz: React.FC<CompoundTypeQuizProps> = ({ compounds, category, onBack, isShuffleMode = false, quizSettings, totalCount: _totalCount = 0, onNextRange }) => {
  const [currentIndex, setCurrentIndex] = useState(0);
  const [selectedAnswer, setSelectedAnswer] = useState<string | null>(null);
  const [showResult, setShowResult] = useState(false);
  const { acceptAnswer, resetAnswerFeedback } = useAnswerFeedback();
  const [score, setScore] = useState(0);
  const [totalAnswered, setTotalAnswered] = useState(0);
  const [isFinished, setIsFinished] = useState(false);
  const [pointScore, setPointScore] = useState(0); // 得点表示モード用
  const [questionStartTime, setQuestionStartTime] = useState<number>(Date.now());
  const [lastQuestionId, setLastQuestionId] = useState<string | null>(null);
  const [consecutiveCount, setConsecutiveCount] = useState(0);
  const isProcessingRef = useRef(false);
  const questionLogsRef = useRef<QuestionLog[]>([]); // セッション内の問題ログ

  // currentCompoundが存在しない場合の処理
  const currentCompound = compounds[currentIndex];
  if (!currentCompound && !isFinished) {
    return (
      <div className="quiz-container">
        <div className="quiz-header">
          <h1>Organic Chemistry Drill</h1>
        </div>
        <div style={{ textAlign: 'center', color: '#ffffff', padding: '40px' }}>
          <p>問題データにエラーがあります。</p>
          <button className="back-button" onClick={onBack} style={{ marginTop: '20px' }}>
            モード選択に戻る
          </button>
        </div>
      </div>
    );
  }

  const correctType = isFinished ? '' : normalizeType(currentCompound?.type);
  const polymer = polymerQuestion(correctType);
  const sortedTypes = useMemo(() => currentCompound
    ? shuffleLearning([normalizeType(currentCompound.type), ...typeDistractors(normalizeType(currentCompound.type))])
    : [], [currentCompound]);

  const handleAnswer = (answer: string) => {
    if (showResult) return;
    if (!acceptAnswer()) return;

    const isCorrect = answer === correctType;
    
    // 効果音を再生
    if (isCorrect) {
      showCorrectFeedback(false);
      playCorrect();
    } else {
      playWrong();
    }
    
    const elapsedSeconds = (Date.now() - questionStartTime) / 1000;
    
    // 連続正解カウント（同じ問題IDが連続で正解した場合のみ）
    const currentQuestionId = currentCompound?.id || '';
    let newConsecutiveCount = 0;
    if (isCorrect && lastQuestionId === currentQuestionId) {
      newConsecutiveCount = consecutiveCount + 1;
      setConsecutiveCount(newConsecutiveCount);
      setLastQuestionId(currentQuestionId); // 正解した場合のみ更新
    } else if (isCorrect) {
      newConsecutiveCount = 1;
      setConsecutiveCount(1);
      setLastQuestionId(currentQuestionId); // 正解した場合のみ更新
    } else {
      setConsecutiveCount(0);
      setLastQuestionId(null); // 間違えた場合はリセット
    }
    
        // スコア計算（得点表示モード）
        if (isCorrect) {
          const points = calculateScore(true, elapsedSeconds, newConsecutiveCount, isShuffleMode);
          setPointScore(prev => prev + points);
        }

    setSelectedAnswer(answer);
    setShowResult(true);
    setTotalAnswered(prev => prev + 1);

    if (isCorrect) {
      setScore(prev => prev + 1);
    }

    // 問題ログを追加
    const getModeAndRangeKey = () => {
      const mode = `compound-type-${category}`;
      const rangeKey = quizSettings?.questionCountMode && quizSettings.questionCountMode === 'batch-10' 
        ? getRangeKey('batch-10', quizSettings.startIndex)
        : quizSettings?.questionCountMode && quizSettings.questionCountMode === 'batch-20'
        ? getRangeKey('batch-20', quizSettings.startIndex)
        : quizSettings?.questionCountMode && quizSettings.questionCountMode === 'batch-40'
        ? getRangeKey('batch-40', quizSettings.startIndex)
        : getRangeKey(quizSettings?.questionCountMode || 'all', undefined, quizSettings?.allQuestionCount);
      return { mode, rangeKey };
    };
    const { mode, rangeKey } = getModeAndRangeKey();
    const questionLog: QuestionLog = {
      questionId: `${mode}|${rangeKey}|${questionLogsRef.current.length}`,
      isCorrect,
      timestamp: Date.now(),
      mode,
      category: 'organic',
    };
    questionLogsRef.current.push(questionLog);
  };

  const handleNext = () => {
    if (isProcessingRef.current) return;
    isProcessingRef.current = true;
    
    const getModeAndRangeKey = () => {
      const mode = `compound-type-${category}`;
      const rangeKey = quizSettings?.questionCountMode && quizSettings.questionCountMode === 'batch-10' 
        ? getRangeKey('batch-10', quizSettings.startIndex)
        : quizSettings?.questionCountMode && quizSettings.questionCountMode === 'batch-20'
        ? getRangeKey('batch-20', quizSettings.startIndex)
        : quizSettings?.questionCountMode && quizSettings.questionCountMode === 'batch-40'
        ? getRangeKey('batch-40', quizSettings.startIndex)
        : getRangeKey(quizSettings?.questionCountMode || 'all', undefined, quizSettings?.allQuestionCount);
      return { mode, rangeKey };
    };

    // 出題範囲と指定件数を適用済みの配列を、進捗表示と終了判定の両方で使う。
    if (totalAnswered >= compounds.length) {
      // 最高記録を保存（モード×範囲ごとに分離）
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
        category: 'organic',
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
        category: 'organic',
        rangeKey,
        correctCount: score,
        totalCount: totalAnswered,
        pointScore,
        accuracy: totalAnswered > 0 ? score / totalAnswered : 0,
        date: dateStr,
        timestamp: now,
        isPublic: activeUser.isPublic,
      };
      pushRecRowToSheetRec(recRow, 'organic').catch(err => console.warn('Failed to push rec row:', err));
      
      setIsFinished(true);
    } else if (currentIndex < compounds.length - 1) {
      setCurrentIndex(prev => prev + 1);
      setSelectedAnswer(null);
      resetAnswerFeedback();
      setShowResult(false);
      setQuestionStartTime(Date.now());
      // 次の問題が異なる場合は連続カウントをリセット（同じ問題IDでなければ）
      const nextCompound = compounds[currentIndex + 1];
      if (nextCompound && nextCompound.id !== lastQuestionId) {
        setConsecutiveCount(0);
      }
    } else {
      // 最高記録を保存（モード×範囲ごとに分離）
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
        category: 'organic',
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
        category: 'organic',
        rangeKey,
        correctCount: score,
        totalCount: totalAnswered,
        pointScore,
        accuracy: totalAnswered > 0 ? score / totalAnswered : 0,
        date: dateStr,
        timestamp: now,
        isPublic: activeUser.isPublic,
      };
      pushRecRowToSheetRec(recRow, 'organic').catch(err => console.warn('Failed to push rec row:', err));
      
      setIsFinished(true);
    }
    
    setTimeout(() => {
      isProcessingRef.current = false;
    }, 300);
  };

  const handleReset = () => {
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
  };

  // quizSettings.startIndexが変更された時（Next押下時）に状態をリセット
  useEffect(() => {
    if (quizSettings?.startIndex !== undefined) {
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
    }
  }, [quizSettings?.startIndex]);

  useEffect(() => {
    if (!isFinished) {
      setSelectedAnswer(null);
      resetAnswerFeedback();
      setShowResult(false);
      setQuestionStartTime(Date.now());
    }
  }, [currentIndex, isFinished]);

  // 結果画面が表示された時にfinish音声を再生
  useEffect(() => {
    if (isFinished && totalAnswered > 0) {
      console.log('[CompoundTypeQuiz] isFinished changed to true, playing finish sound');
      const getModeAndRangeKey = () => {
        const mode = `compound-type-${category}`;
        const rangeKey = quizSettings?.questionCountMode && quizSettings.questionCountMode === 'batch-10' 
          ? getRangeKey('batch-10', quizSettings.startIndex)
          : quizSettings?.questionCountMode && quizSettings.questionCountMode === 'batch-20'
          ? getRangeKey('batch-20', quizSettings.startIndex)
          : quizSettings?.questionCountMode && quizSettings.questionCountMode === 'batch-40'
          ? getRangeKey('batch-40', quizSettings.startIndex)
          : getRangeKey(quizSettings?.questionCountMode || 'all', undefined, quizSettings?.allQuestionCount);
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
      console.log(`[CompoundTypeQuiz] Result: score=${score}/${totalAnswered} (${percentage}%), isNewRecord=${isNewRecord}, isRankIn=${isRankIn}`);
      if (isNewRecord) {
        console.log('[CompoundTypeQuiz] Playing finish sound: type 3 (最高記録更新)');
        playFinishSound(3); // 最高記録更新
      } else if (isRankIn) {
        console.log('[CompoundTypeQuiz] Playing finish sound: type 2 (ランクイン)');
        playFinishSound(2); // ランクイン
      } else if (percentage === 100) {
        console.log('[CompoundTypeQuiz] Playing finish sound: type 5 (満点)');
        playFinishSound(5); // 満点で記録更新でない
      } else if (percentage >= 60) {
        console.log('[CompoundTypeQuiz] Playing finish sound: type 1 (60%以上)');
        playFinishSound(1); // 60%以上
      } else {
        console.log('[CompoundTypeQuiz] Playing finish sound: type 4 (60%未満)');
        playFinishSound(4); // 60%未満
      }
    }
  }, [isFinished, totalAnswered, score, pointScore, category, quizSettings]);

  const displayRange = quizSettings?.questionCountMode && quizSettings.questionCountMode === 'batch-10'
    ? getRangeKey('batch-10', quizSettings.startIndex)
    : quizSettings?.questionCountMode && quizSettings.questionCountMode === 'batch-20'
    ? getRangeKey('batch-20', quizSettings.startIndex)
    : quizSettings?.questionCountMode && quizSettings.questionCountMode === 'batch-40'
    ? getRangeKey('batch-40', quizSettings.startIndex)
    : getRangeKey(quizSettings?.questionCountMode || 'all', undefined, quizSettings?.allQuestionCount);

  return (
    <div className="quiz-container study" data-quiz="compound-type">
      <StudyHeader title="有機化学Drill" current={currentIndex + 1} total={compounds.length}
        onBack={onBack} onReset={handleReset}
        score={<ScoreDisplay score={score} totalAnswered={totalAnswered} pointScore={pointScore}
          showPoints mode={`compound-type-${category}`} rangeKey={displayRange} />} />
      {!isFinished && currentCompound && (
        <StudyBoard onAdvance={showResult && !isFinished ? handleNext : undefined}>
          <div className="question-header">
            <div className="reaction-question-line">
              <span className="question-text-inline">{polymer?.prompt || 'この化合物の分類は？'}</span>
              {!polymer && <div className="question-name-area"><h2>{currentCompound.name}</h2></div>}
            </div>
            <FigureViewer key={currentIndex} figures={[{ label: '問題の構造式', diagram: <StructureViewer structure={currentCompound.structure} /> }]} />
          </div>
          <StructureViewer structure={currentCompound.structure} compoundName={currentCompound.name} />
          <div className="options-grid-compact">
            {sortedTypes.map((option) => {
              const isSelected = selectedAnswer === option;
              const isCorrect = option === correctType;
              const showCorrect = showResult && isCorrect;
              const showIncorrect = showResult && isSelected && !isCorrect;

              return (
                <button
                  key={option}
                  className={`option-button-compact ${showCorrect ? 'correct' : ''} ${showIncorrect ? 'incorrect' : ''} ${isSelected ? 'selected' : ''}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    handleAnswer(option);
                  }}
                  disabled={showResult}
                >
                  <span className="option-text-small">{classificationLabel(option)}</span>
                  {showCorrect && <span className="result-icon-small">✓</span>}
                  {showIncorrect && <span className="result-icon-small">✗</span>}
                </button>
              );
            })}
          </div>
          {showResult && (
            <StudyResult correct={selectedAnswer === correctType} next={handleNext}>
              <AiTutorPanel question={{ id: currentCompound.id, mode: 'compound-type', category, prompt: `${currentCompound.name}の化合物の種類は？`, correct: correctType, selected: selectedAnswer || '', explanation: currentCompound.learningPoint,  }} />
              <LearningPoint point={currentCompound.learningPoint} reason={typeReason(currentCompound, selectedAnswer, correctType)} />
            </StudyResult>
          )}
        </StudyBoard>
      )}

      {isFinished && (() => {
        const mode = `compound-type-${category}`;
        const rangeKey = quizSettings?.questionCountMode && quizSettings.questionCountMode === 'batch-10' 
          ? getRangeKey('batch-10', quizSettings.startIndex)
          : quizSettings?.questionCountMode && quizSettings.questionCountMode === 'batch-20'
          ? getRangeKey('batch-20', quizSettings.startIndex)
          : quizSettings?.questionCountMode && quizSettings.questionCountMode === 'batch-40'
          ? getRangeKey('batch-40', quizSettings.startIndex)
          : getRangeKey(quizSettings?.questionCountMode || 'all', undefined, quizSettings?.allQuestionCount);
        return (
          <QuizSummary
            score={score}
            total={totalAnswered}
            pointScore={pointScore}
            onRestart={handleReset}
            onBack={onBack}
            onNext={onNextRange}
            mode={mode}
            rangeKey={rangeKey}
          />
        );
      })()}
    </div>
  );
};
