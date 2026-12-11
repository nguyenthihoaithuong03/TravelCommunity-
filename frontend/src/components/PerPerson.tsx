import {useLanguage} from '../contexts/LanguageContext';
import '../styles/perPerson.css';
export default function PerPerson(){const {language}=useLanguage();return <span className="tc-per-person">{language==='vi'?'/ người':'/ person'}</span>;}
