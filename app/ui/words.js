// What Moonwalk says in Portuguese. The English is the key, and {} is a name, an app or a key.
// tests/words.mjs fails when something it can say is missing here.
const PORTUGUESE = {
  // signing in
  'Continue with Google': 'Continuar com Google',
  'Continue with GitHub': 'Continuar com GitHub',
  'Try again': 'Tentar de novo',
  'Not now': 'Agora não',
  'Made by DotMoon': 'Feito pela DotMoon', 'More from DotMoon': 'Mais da DotMoon', 'You talk. It types.': 'Você fala. Ele digita.', 'Your files, in color.': 'Seus arquivos, com cor.', 'Notes that remember you.': 'Notas que lembram de você.',
  'Sign in to wake it up.': 'Entre para acordar a lua.',
  'No sign-in is switched on yet.': 'Ainda não dá para entrar.',
  'Still signing in? Finish in your browser, or start again.': 'Ainda entrando? Termine no navegador ou comece de novo.',
  'Back to signing in': 'Voltar para o login',
  'Sign in again.': 'Entre de novo.',
  'signed out': 'Entre de novo.',
  'Sign-in failed.': 'Não deu para entrar.',
  'Unknown sign-in.': 'Não conheço esse login.',
  'Another program is using port {}. Close it and try again.': 'Outro programa está usando a porta {}. Feche ele e tente de novo.',
  'Wayland doesn’t let me use other apps. Pick Xorg when you log in to your computer.': 'O Wayland não me deixa usar outros apps. Escolha Xorg ao entrar no computador.',
  'The computer gave no random numbers.': 'O computador não gerou os números aleatórios.',
  'Sign-in took too long. Try again.': 'O login demorou demais. Tente de novo.',

  // the intro
  'Hey. I’m Moonwalk.': 'Oi. Eu sou o Moonwalk.',
  'Say what you want done. Out loud, or typed.': 'Diga o que você quer. Falando ou digitando.',
  'Move my dentist to Friday': 'Passa meu dentista pra sexta',
  'I do it on your screen, with a cursor of my own.': 'Eu faço na sua tela, com um cursor só meu.',
  'Grab the mouse, and I let go.': 'Pegou no mouse, eu solto.',
  'I live up here.': 'Eu moro aqui em cima.',
  'I live over here.': 'Eu moro aqui.',
  Mon: 'Seg', Tue: 'Ter', Wed: 'Qua', Thu: 'Qui', Fri: 'Sex',
  'Stand-up': 'Reunião', 'Band practice': 'Ensaio', 'Lunch, Bea': 'Almoço, Bia', Dentist: 'Dentista',
  Space: 'Espaço',
  Skip: 'Pular',

  // talking to it
  'Moonwalk menu': 'Menu do Moonwalk',
  'Talk to Moonwalk': 'Falar com o Moonwalk',
  'Tell Moonwalk what you want done': 'Diga ao Moonwalk o que você quer',
  Talk: 'Falar', Send: 'Enviar', 'Stop listening': 'Parar de ouvir',
  'Hey, {}. What are we doing?': 'Oi, {}. O que vamos fazer?',
  'Hey. What are we doing?': 'Oi. O que vamos fazer?',
  'What do you want done?': 'O que você quer que eu faça?',
  Listening: 'Ouvindo',
  Thinking: 'Pensando',
  'Your answer': 'Sua resposta',
  'Sorry, say that again?': 'Desculpa, fala de novo?',
  'No microphone. Type to me instead.': 'Sem microfone. Digite pra mim.',
  'Type to me instead.': 'Digite pra mim.',
  'Your call': 'Você decide',
  'Yes, do it': 'Sim, pode fazer',
  'On it': 'Já vou',
  'Leaving it': 'Deixei pra lá',
  'Done.': 'Pronto.',
  'You’ve got the mouse. I’ve stopped.': 'Você pegou o mouse. Eu parei.',
  'Another app is using Ctrl + Shift + Space, so tap me instead.': 'Outro app já usa Ctrl + Shift + Espaço. Clique em mim.',
  'The bottom? Bold.': 'Embaixo? Que ousadia.',

  // what it is doing
  Clicking: 'Clicando', 'Clicking {}': 'Clicando em {}',
  Typing: 'Digitando', 'Pressing {}': 'Apertando {}',
  Scrolling: 'Rolando a página', Dragging: 'Arrastando', 'Opening {}': 'Abrindo {}',
  'Switching windows': 'Trocando de janela', Looking: 'Olhando', Waiting: 'Esperando',
  'Learning it': 'Aprendendo', 'Forgetting it': 'Esquecendo', 'Keeping an eye on it': 'De olho', 'Looking away': 'Parando de olhar',
  'Type into a command window?': 'Digitar numa janela de comandos?',
  'Press {}?': 'Apertar {}?',
  'Tidying up': 'Arrumando', 'Dressing a folder': 'Vestindo uma pasta', 'Putting it back': 'Colocando de volta', 'Looking through your files': 'Olhando seus arquivos',
  'Move {}?': 'Mover {}?', 'Copy {}?': 'Copiar {}?', 'Rename {}?': 'Renomear {}?', 'Throw away {}?': 'Jogar fora {}?',

  // settings
  Options: 'Opções', Usage: 'Uso', 'Moonwalk settings': 'Ajustes do Moonwalk',
  Language: 'Idioma',
  'Live Speaking': 'Falar ao vivo', 'Always listening': 'Sempre ouvindo',
  'Want to just talk, without calling me first? Whenever somebody speaks, I’d send what they say and what’s on your screen to the AI, to see if it’s for me.': 'Quer só falar, sem me chamar antes? Sempre que alguém falar, eu mando o que a pessoa disse e o que está na sua tela pra IA, pra ver se é comigo.',
  'Answer to “Hey Moonwalk”': 'Atender “Hey Moonwalk”',
  'Open at startup': 'Abrir ao ligar',
  Memory: 'Memória', On: 'Ligada', Off: 'Desligada',
  Soon: 'Em breve', 'Coming soon': 'Em breve', 'Moonwalk at its brightest.': 'O Moonwalk no seu maior brilho.', 'Turn the moon': 'Girar a lua', Back: 'Voltar',
  Routines: 'Rotinas', 'Forget {}': 'Esquecer {}', 'Forget?': 'Esquecer?', 'Watching for you': 'De olho',
  'I’ve been watching for twelve hours, so I stopped. Tell me if I should go on.': 'Faz doze horas que estou de olho, então parei. Me fala se é para continuar.',
  'I lost sight of it, so I can’t tell you when it happens.': 'Perdi de vista, então não consigo te avisar.',
  'The window I was watching closed, so I can’t be sure.': 'A janela que eu olhava fechou, então não tenho certeza.',
  'It’s done.': 'Está pronto.',
  'I can’t keep an eye on it any more, because I can’t reach my AI.': 'Não consigo mais ficar de olho, porque perdi o contato com a minha IA.',
  Microphone: 'Microfone', 'Same as the computer': 'O do computador', 'No microphone': 'Sem microfone',
  'Lives on the': 'Fica',
  Top: 'Em cima', Left: 'Na esquerda', Right: 'Na direita', Bottom: 'Embaixo',
  'Play the intro again': 'Ver a abertura de novo',
  'Sign out': 'Sair da conta',
  Update: 'Atualizar', '{} is here': 'Chegou a {}', 'Checking…': 'Procurando…', 'Updating…': 'Atualizando…',
  'Already the newest': 'Já é a mais nova', 'Open the download': 'Abra o download', 'No internet': 'Sem internet',
  'I can’t change my own file here. Move me to another folder and try again.': 'Não consigo trocar meu arquivo aqui. Me mude de pasta e tente de novo.',
  'That download arrived broken, so I left it. Try again.': 'O download veio com defeito, então deixei pra lá. Tente de novo.',
  'Quit Moonwalk': 'Fechar o Moonwalk',
  'I can’t hear that one. Is it plugged in?': 'Não ouço esse. Está conectado?',
  'Say something.': 'Fala alguma coisa.',
  'I can’t find a microphone.': 'Não achei nenhum microfone.',
  'Remember me': 'Lembrar de mim',
  'Open the files': 'Abrir arquivos', 'Erase it all': 'Apagar tudo', 'Sure? No undo': 'Certeza? Não volta',
  'Saved on this computer. My AI reads it when I work.': 'Fica neste computador. Minha IA lê quando trabalho.',
  'Nothing yet. We just met.': 'Nada ainda. A gente mal se conhece.',
  '{}% used': '{}% usado', 'All used up': 'Acabou', 'Can’t tell yet': 'Ainda não sei',
  'Starts fresh {}.': 'Recomeça {}.',

  // the gift edition
  'The owner of DotMoon sent you this…': 'Quem criou a DotMoon mandou isto para você…', 'Open it': 'Abrir',

  // only on a phone
  'By signing in you let Moonwalk send what you ask to its AI.': 'Ao entrar, você deixa o Moonwalk enviar o que você pede para a IA dele.',
  'Finish in your browser.': 'Termine no navegador.',
  'Let me in': 'Me deixa entrar',
  'Moonwalk reads what’s on your screen and taps for you, only when you ask. What it reads goes to its AI to work out the next step.': 'O Moonwalk lê o que está na sua tela e toca por você, só quando você pede. O que ele lê vai para a IA dele decidir o próximo passo.',
  'See and tap the screen': 'Ver e tocar na tela', 'Turn on Moonwalk in the list': 'Ligue o Moonwalk na lista',
  'Hear you': 'Ouvir você', 'Or just type': 'Ou só digite',
  'Know your weather': 'Saber o clima daí', 'Roughly where you are, if you like': 'Mais ou menos onde você está, se quiser',
  Continue: 'Continuar',
  'Is the switch greyed out?': 'O botão está cinza?',
  'Phones do that to apps from outside a store. Tap the grey switch once. Then open my app info, tap the three dots at the top, and choose “Allow restricted settings”.': 'O celular faz isso com apps de fora da loja. Toque uma vez no botão cinza. Depois abra as informações do app, toque nos três pontinhos lá em cima e escolha “Permitir configurações restritas”.',
  'Open app info': 'Abrir informações do app',
  'Know the weather here': 'Saber o clima daqui',
  'Saved on this phone. My AI reads it when I work.': 'Fica neste celular. Minha IA lê quando trabalho.',
  'Touch the screen, and I let go.': 'Tocou na tela, eu solto.',
  'I live up here. Tap me when you need me.': 'Eu moro aqui em cima. Toque em mim quando precisar.',
  'You’ve got it. I’ve stopped.': 'É com você. Eu parei.',
  'Hey, {}. What now?': 'Oi, {}. E agora?',
  Tapping: 'Tocando', 'Tapping {}': 'Tocando em {}',
  'Going back': 'Voltando', 'Going home': 'Indo para o início',
  'Opening Messages': 'Abrindo Mensagens', 'Opening Phone': 'Abrindo Telefone', 'Opening Mail': 'Abrindo E-mail', 'Opening Maps': 'Abrindo Mapas',
  'Opening notifications': 'Abrindo as notificações', 'Opening recents': 'Abrindo os apps recentes',
  'Send it?': 'Enviar?', 'Answer this permission question?': 'Responder a este pedido de permissão?',
  'Unlock your phone first.': 'Desbloqueie o celular primeiro.',
  'I can’t reach the screen. Open Moonwalk and let me in again.': 'Não consigo ver a tela. Abra o Moonwalk e me deixe entrar de novo.',
  'Open Moonwalk to sign in.': 'Abra o Moonwalk para entrar.',
  'I need a web browser to sign you in.': 'Preciso de um navegador para você entrar.',
  'Another app is using port {}. Close it and try again.': 'Outro app está usando a porta {}. Feche ele e tente de novo.',
  'This phone is out of space.': 'O celular está sem espaço.',
  'Android didn’t allow that': 'O Android não deixou',
  'I couldn’t erase it. Try again.': 'Não consegui apagar. Tente de novo.',

  // when something goes wrong
  offline: 'Não consigo chegar na lua. Confira sua internet.',
  'I couldn’t erase it. Is the file open somewhere?': 'Não consegui apagar. O arquivo está aberto?',
  'That took too many steps, so I stopped. Try a smaller piece of it.': 'Eram passos demais, então parei. Tente uma parte menor.',
  'I lost my train of thought. Try again.': 'Perdi o fio da meada. Tente de novo.',
  'Moonwalk lost its hands. Restart it.': 'O Moonwalk perdeu as mãos. Abra ele de novo.',
  'The wake word didn’t load.': 'O “Hey Moonwalk” não carregou.', 'The part that hears voices didn’t load.': 'A parte que ouve vozes não carregou.',
  'That setting can’t be that.': 'Esse ajuste não pode ser assim.',
  'The computer didn’t allow that.': 'O computador não deixou.',
  'My brain isn’t plugged in yet. The Moonwalk server still needs setting up.': 'Meu cérebro ainda não está ligado. Falta configurar o servidor do Moonwalk.',
  'The Moonwalk server had a problem ({}).': 'O servidor do Moonwalk teve um problema ({}).',
  'The answer got lost on the way.': 'A resposta se perdeu no caminho.',
  'That’s your week used up. I’m back on Monday.': 'Sua semana acabou. Volto na segunda.',
  'That’s too much for me at once.': 'É muita coisa de uma vez pra mim.',
  'Tell me what to look out for.': 'Me diga no que ficar de olho.',
  'I couldn’t read that.': 'Não consegui ler isso.',
  'Tell me what you want done.': 'Me diga o que você quer.',
  'The server is missing its {}.': 'Falta {} no servidor.',
  'My brain isn’t answering. Try again.': 'Meu cérebro não responde. Tente de novo.',
  'The key to my {} doesn’t work. DotMoon has to fix it.': 'Uma das minhas chaves não funciona. A DotMoon precisa arrumar.',
  'My free {} is used up for today. Try me tomorrow.': 'Minha parte grátis de hoje acabou. Me chama amanhã.',
  'My {} is blocked by a privacy setting on OpenRouter. DotMoon has to allow free models there.': 'Um ajuste de privacidade no OpenRouter me bloqueou. A DotMoon precisa liberar.',
  'My {} ran out of credit. DotMoon has to top it up.': 'Meu crédito acabou. A DotMoon precisa recarregar.',
  'My {} is out of breath. Give it a minute.': 'Fiquei sem fôlego. Me dá um minuto.',
  'My {} isn’t answering. Try again.': 'Não tive resposta. Tente de novo.',
  'Something broke on my side. Try again.': 'Algo quebrou do meu lado. Tente de novo.',
  'The computer couldn’t open {}': 'O computador não conseguiu abrir {}',
  'Nothing to say.': 'Não tenho nada pra dizer.',
};

/** The lines English has recordings of. */
export const LINES = {
  'intro-1': 'Oi. Eu sou o Moonwalk.',
  'intro-2': 'Diga o que você quer. Falando ou digitando, tanto faz.',
  'intro-3': 'Eu faço na sua tela, com um cursor só meu.',
  'intro-4': 'Pegou no mouse, eu solto.',
  'intro-5': 'Eu moro aqui em cima. Control, Shift, Espaço, e eu apareço.',
  'hello-1': 'Oi. O que vamos fazer?',
  done: 'Pronto.',
  stopped: 'Você pegou o mouse. Eu parei.',
  confirm: 'Dessa eu preciso de um sim.',
  offline: 'Não consigo chegar na lua. Confira sua internet.',
};

export let portuguese = false;

/** Something the interface says. */
export const t = (words, name = '') => ((portuguese && PORTUGUESE[words]) || words).replace('{}', () => name);

const shapes = Object.keys(PORTUGUESE).filter(k => k.includes('{}')).map(k => [k, new RegExp(`^${k.split('{}').map(p => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('(.+)')}$`, 's')]);
/** The same for a finished sentence from the app or the server, which may already have a name in it. */
export function translated(words) {
  if (!portuguese || Object.hasOwn(PORTUGUESE, words)) return t(words);
  for (const [key, shape] of shapes) { const found = shape.exec(words); if (found) return t(key, found[1]); }
  return words;
}

// The page is written in English. This remembers each piece, so it can go back and forth.
const pieces = [];
const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT);
while (walk.nextNode()) {
  const n = walk.currentNode;
  if (n.nodeType === 3) { const words = n.data.trim(); if (PORTUGUESE[words]) pieces.push(() => { n.data = t(words); }); continue; }
  for (const name of ['aria-label', 'title']) { const words = n.getAttribute(name); if (PORTUGUESE[words]) pieces.push(() => n.setAttribute(name, t(words))); }
}
export function choose(yes) {
  portuguese = !!yes;
  document.documentElement.lang = portuguese ? 'pt-BR' : 'en';
  for (const say of pieces) say();
}
